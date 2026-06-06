// database/seed.js
// Run this ONCE to create your default channels and an admin account.
// After running it, you'll use the desktop admin UI to add more users.

const bcrypt = require('bcryptjs');
const db = require('./db');

console.log('Seeding database...');

// ── Create default channels ────────────────────────────────
const channels = [
  { name: 'Front End',   description: 'Front of house staff',      color: '#4A90D9' },
  { name: 'Back End',    description: 'Back of house staff',        color: '#7ED321' },
  { name: 'Management',  description: 'Management and security',    color: '#D0021B' },
];

const insertChannel = db.prepare(`
  INSERT OR IGNORE INTO channels (name, description, color) VALUES (?, ?, ?)
`);

for (const ch of channels) {
  insertChannel.run(ch.name, ch.description, ch.color);
  console.log(`  Channel created: ${ch.name}`);
}

// ── Create default admin account ──────────────────────────
// IMPORTANT: Change this password immediately after first login!
const adminPassword = bcrypt.hashSync('admin1234', 10);

const insertUser = db.prepare(`
  INSERT OR IGNORE INTO users (username, password, display_name, role, marker_number)
  VALUES (?, ?, ?, ?, ?)
`);

insertUser.run('admin', adminPassword, 'Administrator', 'admin', null);
console.log('  Admin user created — username: admin / password: admin1234');
console.log('  ⚠️  Change this password before going live!');

console.log('Seeding complete.');