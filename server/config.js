// config.js
// Central place for all settings. 
// Change JWT_SECRET to any long random string before going live.

module.exports = {
  PORT: 3000,
  JWT_SECRET: 'eventcomms-secret-change-this-later',
  JWT_EXPIRES_IN: '12h',        // tokens expire after 12 hours
  DB_PATH: './database/comms.db',
  MAX_TRANSMISSION_SECONDS: 45, // auto-cut open mic after 45 seconds
};