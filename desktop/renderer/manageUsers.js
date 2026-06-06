// manageUsers.js
// Powers the "Manage Users" modal on the admin dashboard.
// Loaded after app.js in app.html via: <script src="manageUsers.js"></script>
//
// Features:
//   - Lists all users with role, channel, and status
//   - View plain-text password for any user
//   - Reset password for any user
//   - Deactivate / reactivate users

(function () {

  // ── Helpers ───────────────────────────────────────────────────────────────

  function getServerURL() {
    const addr = localStorage.getItem('serverAddress') || 'localhost';
    return `http://${addr}:3000`;
  }

  function getToken() {
    return localStorage.getItem('authToken') || '';
  }

  function authHeaders() {
    return {
      'Content-Type':  'application/json',
      'Authorization': `Bearer ${getToken()}`,
    };
  }

  function showMUStatus(message, type /* 'success' | 'error' */) {
    const el = document.getElementById('mu2-status');
    el.textContent = message;
    el.className   = `modal-status ${type}`;
    el.classList.remove('hidden');
    if (type === 'success') {
      setTimeout(() => el.classList.add('hidden'), 4000);
    }
  }

  function clearMUStatus() {
    const el = document.getElementById('mu2-status');
    if (el) {
      el.classList.add('hidden');
      el.textContent = '';
    }
  }

  // Role badge colours — matches the rest of the UI
  const ROLE_COLORS = {
    admin:      '#D0021B',
    management: '#F5A623',
    staff:      '#4A90D9',
  };

  // ── Open / Close ──────────────────────────────────────────────────────────

  window.openManageUsersModal = async function () {
    clearMUStatus();
    document.getElementById('manageUsersOverlay').classList.remove('hidden');
    await loadUserList();
  };

  window.closeManageUsersModal = function () {
    document.getElementById('manageUsersOverlay').classList.add('hidden');
    // Hide any open password rows
    document.querySelectorAll('.mu2-pw-row').forEach(el => el.classList.add('hidden'));
  };

  window.handleManageUsersOverlayClick = function (event) {
    if (event.target === document.getElementById('manageUsersOverlay')) {
      closeManageUsersModal();
    }
  };

  // ── Load and render user list ─────────────────────────────────────────────

  async function loadUserList() {
    const tbody = document.getElementById('mu2-tbody');
    tbody.innerHTML = '<tr><td colspan="6" class="mu2-loading">Loading users…</td></tr>';

    try {
      const res  = await fetch(`${getServerURL()}/admin/users`, { headers: authHeaders() });
      const data = await res.json();

      if (!res.ok) {
        tbody.innerHTML = `<tr><td colspan="6" class="mu2-error">${data.error || 'Failed to load users.'}</td></tr>`;
        return;
      }

      if (!data.users || data.users.length === 0) {
        tbody.innerHTML = '<tr><td colspan="6" class="mu2-loading">No users found.</td></tr>';
        return;
      }

      tbody.innerHTML = data.users.map(u => buildUserRow(u)).join('');

    } catch (err) {
      tbody.innerHTML = `<tr><td colspan="6" class="mu2-error">Cannot reach server.</td></tr>`;
    }
  }

  function buildUserRow(u) {
    const roleColor   = ROLE_COLORS[u.role] || '#888';
    const statusLabel = u.is_active ? '● Active' : '○ Inactive';
    const statusClass = u.is_active ? 'mu2-active' : 'mu2-inactive';
    const channelName = u.channel_name || (u.role === 'staff' ? '⚠ No channel' : '—');
    const initials    = u.display_name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2);

    return `
      <tr class="mu2-row ${u.is_active ? '' : 'mu2-row-inactive'}" data-user-id="${u.id}">
        <td class="mu2-col-name">
          <div class="mu2-name-cell">
            <div class="mu2-avatar" style="background:${roleColor}">${initials}</div>
            <div>
              <div class="mu2-display-name">${u.display_name}</div>
              <div class="mu2-username">@${u.username}</div>
            </div>
          </div>
        </td>
        <td>
          <span class="mu2-role-badge" style="background:${roleColor}22;color:${roleColor}">
            ${u.role.charAt(0).toUpperCase() + u.role.slice(1)}
          </span>
        </td>
        <td class="mu2-col-channel">${channelName}</td>
        <td><span class="${statusClass}">${statusLabel}</span></td>
        <td class="mu2-col-pw">
          <!-- Password display area (hidden until "View" is clicked) -->
          <div class="mu2-pw-row hidden" id="pw-row-${u.id}">
            <span class="mu2-pw-text" id="pw-text-${u.id}">••••••••</span>
            <button class="mu2-btn mu2-btn-sm" onclick="copyPassword(${u.id})">Copy</button>
          </div>
          <!-- Reset form (hidden until "Reset" is clicked) -->
          <div class="mu2-reset-row hidden" id="reset-row-${u.id}">
            <input class="mu2-pw-input" type="text" id="reset-input-${u.id}"
                   placeholder="New password" autocomplete="off" />
            <button class="mu2-btn mu2-btn-sm mu2-btn-confirm"
                    onclick="confirmResetPassword(${u.id})">Save</button>
            <button class="mu2-btn mu2-btn-sm mu2-btn-cancel"
                    onclick="cancelReset(${u.id})">✕</button>
          </div>
        </td>
        <td class="mu2-col-actions">
          <button class="mu2-btn mu2-btn-view"   onclick="viewPassword(${u.id})">View PW</button>
          <button class="mu2-btn mu2-btn-reset"  onclick="startResetPassword(${u.id})">Reset PW</button>
          ${u.is_active
            ? `<button class="mu2-btn mu2-btn-deactivate" onclick="deactivateUser(${u.id}, '${u.display_name}')">Deactivate</button>`
            : `<button class="mu2-btn mu2-btn-reactivate" onclick="reactivateUser(${u.id}, '${u.display_name}')">Reactivate</button>`
          }
        </td>
      </tr>`;
  }

  // ── View Password ─────────────────────────────────────────────────────────

  window.viewPassword = async function (userId) {
    const pwRow  = document.getElementById(`pw-row-${userId}`);
    const pwText = document.getElementById(`pw-text-${userId}`);

    // Toggle off if already showing
    if (!pwRow.classList.contains('hidden')) {
      pwText.textContent = '••••••••';
      pwRow.classList.add('hidden');
      return;
    }

    pwText.textContent = 'Loading…';
    pwRow.classList.remove('hidden');

    try {
      const res  = await fetch(`${getServerURL()}/admin/users/${userId}/password`, {
        headers: authHeaders(),
      });
      const data = await res.json();

      if (!res.ok) {
        pwText.textContent = data.error || 'Error';
        return;
      }

      pwText.textContent = data.password || '(empty)';

      // Auto-hide after 30 seconds for security
      setTimeout(() => {
        if (pwText.textContent !== '••••••••') {
          pwText.textContent = '••••••••';
          pwRow.classList.add('hidden');
        }
      }, 30000);

    } catch (err) {
      pwText.textContent = 'Server error';
    }
  };

  window.copyPassword = function (userId) {
    const text = document.getElementById(`pw-text-${userId}`)?.textContent;
    if (!text || text === '••••••••' || text === 'Loading…') return;
    navigator.clipboard.writeText(text).then(() => {
      showMUStatus('Password copied to clipboard.', 'success');
    });
  };

  // ── Reset Password ────────────────────────────────────────────────────────

  window.startResetPassword = function (userId) {
    // Hide any other open reset rows first
    document.querySelectorAll('.mu2-reset-row').forEach(el => {
      if (el.id !== `reset-row-${userId}`) el.classList.add('hidden');
    });

    const resetRow = document.getElementById(`reset-row-${userId}`);
    resetRow.classList.toggle('hidden');

    if (!resetRow.classList.contains('hidden')) {
      document.getElementById(`reset-input-${userId}`).focus();
    }
  };

  window.cancelReset = function (userId) {
    const resetRow = document.getElementById(`reset-row-${userId}`);
    resetRow.classList.add('hidden');
    document.getElementById(`reset-input-${userId}`).value = '';
  };

  window.confirmResetPassword = async function (userId) {
    const input    = document.getElementById(`reset-input-${userId}`);
    const newPw    = input.value.trim();

    if (!newPw || newPw.length < 4) {
      showMUStatus('New password must be at least 4 characters.', 'error');
      input.focus();
      return;
    }

    try {
      const res  = await fetch(`${getServerURL()}/admin/users/${userId}`, {
        method:  'PATCH',
        headers: authHeaders(),
        body:    JSON.stringify({ password: newPw }),
      });
      const data = await res.json();

      if (!res.ok) {
        showMUStatus(data.error || 'Failed to reset password.', 'error');
        return;
      }

      showMUStatus(`✓ Password reset successfully.`, 'success');
      cancelReset(userId);

      // If the password was visible, hide it (it's now stale)
      const pwRow = document.getElementById(`pw-row-${userId}`);
      if (pwRow && !pwRow.classList.contains('hidden')) {
        document.getElementById(`pw-text-${userId}`).textContent = '••••••••';
        pwRow.classList.add('hidden');
      }

    } catch (err) {
      showMUStatus('Server error — could not reset password.', 'error');
    }
  };

  // ── Deactivate / Reactivate ───────────────────────────────────────────────

  window.deactivateUser = async function (userId, displayName) {
    if (!confirm(`Deactivate "${displayName}"? They will not be able to log in.`)) return;

    try {
      const res  = await fetch(`${getServerURL()}/admin/users/${userId}`, {
        method:  'DELETE',
        headers: authHeaders(),
      });
      const data = await res.json();

      if (!res.ok) {
        showMUStatus(data.error || 'Failed to deactivate user.', 'error');
        return;
      }

      showMUStatus(`✓ ${displayName} deactivated.`, 'success');
      await loadUserList();

    } catch (err) {
      showMUStatus('Server error — could not deactivate user.', 'error');
    }
  };

  window.reactivateUser = async function (userId, displayName) {
    try {
      const res  = await fetch(`${getServerURL()}/admin/users/${userId}`, {
        method:  'PATCH',
        headers: authHeaders(),
        body:    JSON.stringify({ is_active: true }),
      });
      const data = await res.json();

      if (!res.ok) {
        showMUStatus(data.error || 'Failed to reactivate user.', 'error');
        return;
      }

      showMUStatus(`✓ ${displayName} reactivated.`, 'success');
      await loadUserList();

    } catch (err) {
      showMUStatus('Server error — could not reactivate user.', 'error');
    }
  };

  // ── Keyboard: Escape closes modal ─────────────────────────────────────────

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      const overlay = document.getElementById('manageUsersOverlay');
      if (overlay && !overlay.classList.contains('hidden')) {
        closeManageUsersModal();
      }
    }
  });

  // ── Refresh button ────────────────────────────────────────────────────────

  window.refreshUserList = async function () {
    clearMUStatus();
    await loadUserList();
  };

})();