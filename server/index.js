// index.js
// This is what you run to start the server.
// It wires together Express (HTTP) and Socket.io (real-time).

const express  = require('express');
const http     = require('http');
const { Server } = require('socket.io');
const cors     = require('cors');
const config   = require('./config');

// Import our modules
require('./database/db');              // ensures DB + tables exist on startup
const authRoutes        = require('./routes/auth');
const registerHandlers  = require('./socket/handlers');

// ── Set up Express ───────────────────────────────────────────
const app = express();
app.use(cors());                        // allow connections from our app
app.use(express.json());                // parse JSON request bodies

// Mount routes
const adminRoutes = require('./routes/admin');
app.use('/admin', adminRoutes);
app.use('/auth', authRoutes);

// Simple health check — visit http://localhost:3000/health in a browser
app.get('/health', (req, res) => {
  res.json({ status: 'ok', message: 'Zombie Farms Staff Communication server is running.' });
});

// ── Set up Socket.io ─────────────────────────────────────────
const httpServer = http.createServer(app);
const io = new Server(httpServer, {
  cors: { origin: '*' },               // allow all origins on local network
  maxHttpBufferSize: 1e6,              // 1MB max message (enough for audio chunks)
});

// Register all our real-time event handlers
registerHandlers(io);

// ── Start listening ──────────────────────────────────────────
httpServer.listen(config.PORT, '0.0.0.0', () => {
  console.log('');
  console.log('✅ Zombie Farms Staff Communication Server is running!');
  console.log(`   Local:   http://localhost:${config.PORT}`);
  console.log(`   Network: http://<your-local-ip>:${config.PORT}`);
  console.log('');
  console.log('   Other devices on Wi-Fi should connect to the Network address above.');
  console.log('   To find your local IP: run  ipconfig  in Command Prompt');
  console.log('');
});
