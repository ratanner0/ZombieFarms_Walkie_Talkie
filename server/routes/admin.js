// routes/admin.js
// Admin-only endpoints for managing users.
// All routes require a valid JWT with role = 'admin'.
//
// Mount this in server/main.js:
//   const adminRoutes = require('./routes/admin');
//   app.use('/admin', adminRoutes);

const express = require('express');
const router  = express.Router();
const bcrypt  = require('bcryptjs');
const jwt     = require('jsonwebtoken');
const db      = require('../database/db');
const config  = require('../config');

// ── Middleware: verify JWT and require admin role ─────────────
function requireAdmin(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'No token provided.' });
  }
  const token = authHeader.split(' ')[1];
  try {
    const decoded = jwt.verify(token, config.JWT_SECRET);
    if (decoded.role !== 'admin') {
      return res.status(403).json({ error: 'Admin access required.' });
    }
    req.adminUser = decoded;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired token.' });
  }
}

// ── GET /admin/users ─ list all users ───────────────────────
// Returns users WITHOUT passwords (use /admin/users/:id/password for that)
router.get('/users', requireAdmin, (req, res) => {
  const users = db.prepare(`
    SELECT u.id, u.username, u.display_name, u.role,
           u.channel_id, u.is_active, u.created_at,
           u.marker_number,
           c.name as channel_name
    FROM users u
    LEFT JOIN channels c ON u.channel_id = c.id
    ORDER BY u.role ASC, u.display_name ASC
  `).all();

  res.json({ users });
});

// ── GET /admin/users/:id/password ─ retrieve plain-text password ─
// NOTE: This only works because passwords are stored as plain text.
// The endpoint is admin-only and should only be used for staff support.
router.get('/users/:id/password', requireAdmin, (req, res) => {
  const { id } = req.params;

  const user = db.prepare('SELECT id, username, password FROM users WHERE id = ?').get(id);
  if (!user) {
    return res.status(404).json({ error: 'User not found.' });
  }

  console.log(`[ADMIN] Password viewed for user ${user.username} by ${req.adminUser.username}`);

  res.json({ password: user.password });
});

// ── GET /admin/channels ─ list all channels (for the dropdown) ─
router.get('/channels', requireAdmin, (req, res) => {
  const channels = db.prepare(`
    SELECT id, name, color FROM channels ORDER BY id
  `).all();
  res.json({ channels });
});

// ── POST /admin/users ─ create a new user ─────────────────────
// Body: { username, password, display_name, role, channel_id }
router.post('/users', requireAdmin, (req, res) => {
  const { username, password, display_name, role, channel_id, marker_number } = req.body;

  // Validate required fields
  if (!username || !password || !display_name || !role) {
    return res.status(400).json({
      error: 'username, password, display_name, and role are all required.',
    });
  }

  const validRoles = ['staff', 'management', 'admin'];
  if (!validRoles.includes(role)) {
    return res.status(400).json({
      error: `role must be one of: ${validRoles.join(', ')}`,
    });
  }

  // Staff must have a channel; management/admin do not need one
  if (role === 'staff' && !channel_id) {
    return res.status(400).json({
      error: 'Staff users must be assigned to a channel.',
    });
  }

  // Check for duplicate username
  const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
  if (existing) {
    return res.status(409).json({ error: `Username "${username}" is already taken.` });
  }

  // Store plain text password directly (no hashing — admin can retrieve it)
  // Also store a bcrypt hash separately for login so bcrypt.compareSync still works
  const hashedPassword = bcrypt.hashSync(password, 10);

  // We store plain text in a separate column for admin retrieval.
  // First ensure the column exists (migration-safe).
  const cols = db.prepare('PRAGMA table_info(users)').all();
  if (!cols.some(c => c.name === 'plain_password')) {
    db.exec('ALTER TABLE users ADD COLUMN plain_password TEXT DEFAULT NULL');
    console.log('[DB] Migration: added plain_password column');
  }

  const result = db.prepare(`
    INSERT INTO users (username, password, plain_password, display_name, role, channel_id, marker_number, is_active)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1)
  `).run(username, hashedPassword, password, display_name, role, channel_id || null, marker_number ?? null);

  console.log(`[ADMIN] New user created: ${username} (${role}) by ${req.adminUser.username}`);

  res.status(201).json({
    message: 'User created successfully.',
    user: {
      id:            result.lastInsertRowid,
      username,
      display_name,
      role,
      channel_id:    channel_id || null,
      marker_number: marker_number ?? null,
      is_active:     1,
    },
  });
});

// ── PATCH /admin/users/:id ─ update a user ───────────────────
// Can change: display_name, role, channel_id, is_active, password, marker_number
router.patch('/users/:id', requireAdmin, (req, res) => {
  const { id } = req.params;
  const { display_name, role, channel_id, is_active, password, marker_number } = req.body;

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!user) {
    return res.status(404).json({ error: 'User not found.' });
  }

  // Build dynamic update
  const updates = [];
  const values  = [];

  if (display_name  !== undefined) { updates.push('display_name = ?');  values.push(display_name); }
  if (role          !== undefined) { updates.push('role = ?');           values.push(role); }
  if (channel_id    !== undefined) { updates.push('channel_id = ?');     values.push(channel_id); }
  if (is_active     !== undefined) { updates.push('is_active = ?');      values.push(is_active ? 1 : 0); }
  if (marker_number !== undefined) { updates.push('marker_number = ?');  values.push(marker_number ?? null); }

  if (password !== undefined) {
    // Update both the bcrypt hash (for login) and the plain text (for admin retrieval)
    const hash = bcrypt.hashSync(password, 10);
    updates.push('password = ?');
    values.push(hash);
    updates.push('plain_password = ?');
    values.push(password);
  }

  if (updates.length === 0) {
    return res.status(400).json({ error: 'No fields to update.' });
  }

  values.push(id);
  db.prepare(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`).run(...values);

  console.log(`[ADMIN] User ${user.username} updated by ${req.adminUser.username}`);

  const updated = db.prepare(`
    SELECT u.id, u.username, u.display_name, u.role,
           u.channel_id, u.is_active, u.marker_number, c.name as channel_name
    FROM users u
    LEFT JOIN channels c ON u.channel_id = c.id
    WHERE u.id = ?
  `).get(id);

  res.json({ message: 'User updated.', user: updated });
});

// ── DELETE /admin/users/:id ─ deactivate (soft delete) ───────
router.delete('/users/:id', requireAdmin, (req, res) => {
  const { id } = req.params;
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!user) {
    return res.status(404).json({ error: 'User not found.' });
  }
  // Soft-delete (set is_active = 0) rather than actually removing —
  // keeps audit history and prevents accidents.
  db.prepare('UPDATE users SET is_active = 0 WHERE id = ?').run(id);
  console.log(`[ADMIN] User ${user.username} deactivated by ${req.adminUser.username}`);
  res.json({ message: `User "${user.username}" has been deactivated.` });
});

module.exports = router;