// addUser.js
// Powers the "Add User" modal on the admin dashboard.
// Loaded after app.js in app.html via:  <script src="addUser.js"></script>
//
// Depends on:
//   localStorage.authToken     — set by index.html after login
//   localStorage.serverAddress — set by index.html after login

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

  // Show a status message inside the modal (clears itself after 4s on success)
  function showStatus(message, type /* 'success' | 'error' */) {
    const el = document.getElementById('mu-status');
    el.textContent = message;
    el.className   = `modal-status ${type}`;
    el.classList.remove('hidden');
    if (type === 'success') {
      setTimeout(() => el.classList.add('hidden'), 4000);
    }
  }

  function clearStatus() {
    const el = document.getElementById('mu-status');
    el.classList.add('hidden');
    el.textContent = '';
    el.className   = 'modal-status hidden';
  }

  // Reset every field in the form back to defaults
  function resetForm() {
    document.getElementById('mu-display').value  = '';
    document.getElementById('mu-username').value = '';
    document.getElementById('mu-password').value = '';
    document.getElementById('mu-role').value     = 'staff';
    document.getElementById('mu-channel').value  = '';
    document.getElementById('mu-marker').value   = '';   // ← ADD THIS LINE
    document.getElementById('mu-channel-group').classList.remove('dimmed');
    clearStatus();
    setSubmitLoading(false);
  }

  function setSubmitLoading(loading) {
    const btn = document.getElementById('mu-submit-btn');
    btn.disabled    = loading;
    btn.textContent = loading ? 'Creating…' : 'Create User';
  }

  // ── Modal open / close ────────────────────────────────────────────────────

  window.openAddUserModal = function () {
    resetForm();
    const overlay = document.getElementById('addUserOverlay');
    overlay.classList.remove('hidden');
    // Focus the first field for keyboard users
    setTimeout(() => document.getElementById('mu-display').focus(), 50);
  };

  window.closeAddUserModal = function () {
    document.getElementById('addUserOverlay').classList.add('hidden');
  };

  // Close if the dark backdrop itself is clicked (not the card)
  window.handleOverlayClick = function (event) {
    if (event.target === document.getElementById('addUserOverlay')) {
      closeAddUserModal();
    }
  };

  // ── Role change — dim channel selector for non-Staff roles ───────────────

  window.handleRoleChange = function () {
    const role         = document.getElementById('mu-role').value;
    const channelGroup = document.getElementById('mu-channel-group');
    if (role === 'staff') {
      channelGroup.classList.remove('dimmed');
    } else {
      channelGroup.classList.add('dimmed');
      document.getElementById('mu-channel').value = ''; // clear the selection
    }
  };

  // ── Submit ────────────────────────────────────────────────────────────────

  window.submitNewUser = async function () {
    clearStatus();

    const display_name   = document.getElementById('mu-display').value.trim();
    const username       = document.getElementById('mu-username').value.trim();
    const password       = document.getElementById('mu-password').value;
    const role           = document.getElementById('mu-role').value;
    const channel_id     = document.getElementById('mu-channel').value || null;
    const marker_number  = document.getElementById('mu-marker').value   // ← ADD THIS LINE
                             ? parseInt(document.getElementById('mu-marker').value, 10)
                             : null;

    // ── Client-side validation ──────────────────────────────────────────────
    if (!display_name) {
      showStatus('Display name is required.', 'error');
      document.getElementById('mu-display').focus();
      return;
    }
    if (!username) {
      showStatus('Username is required.', 'error');
      document.getElementById('mu-username').focus();
      return;
    }
    if (username.includes(' ')) {
      showStatus('Username cannot contain spaces.', 'error');
      document.getElementById('mu-username').focus();
      return;
    }
    if (!password || password.length < 6) {
      showStatus('Password must be at least 6 characters.', 'error');
      document.getElementById('mu-password').focus();
      return;
    }
    if (role === 'staff' && !channel_id) {
      showStatus('Staff users must be assigned to a channel.', 'error');
      document.getElementById('mu-channel').focus();
      return;
    }

    // ── Submit to server ────────────────────────────────────────────────────
    setSubmitLoading(true);

    try {
      const response = await fetch(`${getServerURL()}/admin/users`, {
        method:  'POST',
        headers: authHeaders(),
        body: JSON.stringify({ display_name, username, password, role, channel_id, marker_number }),
      });

      const data = await response.json();

      if (!response.ok) {
        showStatus(data.error || 'Failed to create user.', 'error');
        setSubmitLoading(false);
        return;
      }

      // ── Success ─────────────────────────────────────────────────────────
      showStatus(`✓ User "${username}" created successfully!`, 'success');
      setSubmitLoading(false);

      // Close the modal after a short delay so the user sees the confirmation
      setTimeout(() => closeAddUserModal(), 1200);

    } catch (err) {
      showStatus(
        err.message.includes('fetch')
          ? 'Cannot reach the server. Is it running?'
          : err.message,
        'error'
      );
      setSubmitLoading(false);
    }
  };

  // ── Keyboard shortcut: Escape closes the modal ────────────────────────────

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      const overlay = document.getElementById('addUserOverlay');
      if (!overlay.classList.contains('hidden')) {
        closeAddUserModal();
      }
    }
  });

  // ── Keyboard shortcut: Enter in the last field submits ────────────────────

  ['mu-display', 'mu-username', 'mu-password'].forEach(function (id) {
    document.getElementById(id).addEventListener('keydown', function (e) {
      if (e.key === 'Enter') window.submitNewUser();
    });
  });

})();
