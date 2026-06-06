// routes/auth.js
// Handles the login endpoint. 
// Mobile and desktop apps POST to /auth/login with username + password.
// If valid, returns a JWT token they use for all future requests.

const express = require('express');
const router  = express.Router();
const bcrypt  = require('bcryptjs');
const jwt     = require('jsonwebtoken');
const db      = require('../database/db');
const config  = require('../config');

router.post('/login', (req, res) => {
  const { username, password } = req.body;

  // Basic input check
  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password are required.' });
  }

  // Look up user in database
  const user = db.prepare(`
    SELECT u.*, c.name as channel_name 
    FROM users u
    LEFT JOIN channels c ON u.channel_id = c.id
    WHERE u.username = ? AND u.is_active = 1
  `).get(username);

  // User not found or account disabled
  if (!user) {
    return res.status(401).json({ error: 'Invalid username or password.' });
  }

  // Check password against stored hash
  const passwordValid = bcrypt.compareSync(password, user.password);
  if (!passwordValid) {
    return res.status(401).json({ error: 'Invalid username or password.' });
  }

  // Build the JWT payload — this is what gets stored on the device
  const payload = {
    id:            user.id,
    username:      user.username,
    display_name:  user.display_name,
    role:          user.role,
    channel_id:    user.channel_id,
    channel_name:  user.channel_name,
    marker_number: user.marker_number,   // ← ADD THIS LINE
  };

  const token = jwt.sign(payload, config.JWT_SECRET, {
    expiresIn: config.JWT_EXPIRES_IN,
  });

  console.log(`[AUTH] Login success: ${user.username} (${user.role})`);

  return res.json({
    token,
    user: payload,   // send user info back so the app can set up its UI
  });
});

module.exports = router;