const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const http = require('http');
const WebSocket = require('ws');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

const JWT_SECRET = process.env.JWT_SECRET || 'telegram-clone-secret-key-2024';
const PORT = process.env.PORT || 3001;

// ─── CORS ──────────────────────────────────────────────────────────────────
app.use(cors({
  origin: '*', // разрешаем все домены (можно сузить до своего фронтенда)
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));
app.use(express.json({ limit: '10mb' }));

// ─── Папка для аватарок ─────────────────────────────────────────────────────
const uploadsDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir);
app.use('/uploads', express.static(uploadsDir));

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadsDir),
  filename: (req, file, cb) => cb(null, `${uuidv4()}${path.extname(file.originalname)}`),
});
const upload = multer({ storage, limits: { fileSize: 5 * 1024 * 1024 } });

// ─── База данных в памяти (простая, без файла) ──────────────────────────────
const db = {
  users: {},      // username -> user
  chats: {},      // chatId -> chat
  messages: {},   // chatId -> [messages]
  chatMembers: {}, // chatId -> [usernames]
};

// ─── Хелперы ─────────────────────────────────────────────────────────────────
function makeToken(user) {
  return jwt.sign({ id: user.id, username: user.username }, JWT_SECRET, { expiresIn: '30d' });
}

function authMiddleware(req, res, next) {
  const header = req.headers['authorization'];
  if (!header) return res.status(401).json({ message: 'Нет токена' });
  const token = header.split(' ')[1];
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ message: 'Токен недействителен' });
  }
}

function safeUser(u) {
  if (!u) return null;
  const { password, ...rest } = u;
  return rest;
}

// ─── AUTH ────────────────────────────────────────────────────────────────────
app.post('/auth/register', async (req, res) => {
  try {
    const { username, email, password, displayName } = req.body;
    if (!username || !password || !displayName) {
      return res.status(400).json({ message: 'Заполните все поля' });
    }
    const clean = username.replace('@', '').toLowerCase();
    if (db.users[clean]) {
      return res.status(409).json({ message: 'Пользователь уже существует' });
    }
    const hashed = await bcrypt.hash(password, 10);
    const user = {
      id: uuidv4(),
      username: clean,
      email: email || '',
      displayName,
      avatar: null,
      bio: '',
      password: hashed,
      createdAt: new Date().toISOString(),
    };
    db.users[clean] = user;
    const token = makeToken(user);
    res.json({ token, user: safeUser(user) });
  } catch (e) {
    res.status(500).json({ message: 'Ошибка сервера' });
  }
});

app.post('/auth/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    const clean = username.replace('@', '').toLowerCase();
    const user = db.users[clean];
    if (!user) return res.status(401).json({ message: 'Пользователь не найден' });
    const ok = await bcrypt.compare(password, user.password);
    if (!ok) return res.status(401).json({ message: 'Неверный пароль' });
    const token = makeToken(user);
    res.json({ token, user: safeUser(user) });
  } catch (e) {
    res.status(500).json({ message: 'Ошибка сервера' });
  }
});

app.get('/auth/me', authMiddleware, (req, res) => {
  const user = db.users[req.user.username];
  if (!user) return res.status(404).json({ message: 'Не найден' });
  res.json(safeUser(user));
});

// ─── USERS ───────────────────────────────────────────────────────────────────
app.put('/users/me', authMiddleware, (req, res) => {
  const user = db.users[req.user.username];
  if (!user) return res.status(404).json({ message: 'Не найден' });
  const { displayName, bio, avatar } = req.body;
  if (displayName) user.displayName = displayName;
  if (bio !== undefined) user.bio = bio;
  if (avatar !== undefined) user.avatar = avatar;
  res.json(safeUser(user));
});

app.get('/users/search', authMiddleware, (req, res) => {
  const q = (req.query.q || '').toLowerCase();
  if (!q) return res.json([]);
  const results = Object.values(db.users)
    .filter(u => u.username !== req.user.username &&
      (u.username.includes(q) || u.displayName.toLowerCase().includes(q)))
    .map(safeUser)
    .slice(0, 20);
  res.json(results);
});

// ─── SEARCH ──────────────────────────────────────────────────────────────────
app.get('/search', authMiddleware, (req, res) => {
  const q = (req.query.q || '').toLowerCase();
  if (!q) return res.json([]);
  const results = Object.values(db.users)
    .filter(u => u.username !== req.user.username &&
      (u.username.includes(q) || u.displayName.toLowerCase().includes(q)))
    .map(safeUser)
    .slice(0, 20);
  res.json(results);
});

// ─── UPLOAD ──────────────────────────────────────────────────────────────────
app.post('/upload/avatar', authMiddleware, upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ message: 'Файл не загружен' });
  const url = `${req.protocol}://${req.get('host')}/uploads/${req.file.filename}`;
  res.json({ url });
});

app.post('/upload', authMiddleware, upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ message: 'Файл не загружен' });
  const url = `${req.protocol}://${req.get('host')}/uploads/${req.file.filename}`;
  res.json({ url, filename: req.file.filename, size: req.file.size });
});

// ─── CHATS ───────────────────────────────────────────────────────────────────
app.get('/chats', authMiddleware, (req, res) => {
  const myChats = Object.values(db.chats).filter(chat => {
    const members = db.chatMembers[chat.id] || [];
    return members.includes(req.user.username);
  });
  res.json(myChats);
});

app.post('/chats', authMiddleware, (req, res) => {
  const { userId } = req.body; // userId здесь это username другого пользователя
  const other = db.users[userId];
  if (!other) return res.status(404).json({ message: 'Пользователь не найден' });

  // Проверяем нет ли уже чата между этими двумя
  const existing = Object.values(db.chats).find(chat => {
    if (chat.type !== 'chat') return false;
    const members = db.chatMembers[chat.id] || [];
    return members.includes(req.user.username) && members.includes(userId);
  });
  if (existing) return res.json(existing);

  const chatId = uuidv4();
  const chat = {
    id: chatId,
    type: 'chat',
    name: other.displayName,
    avatar: other.avatar,
    lastMessage: null,
    unreadCount: 0,
    createdAt: new Date().toISOString(),
  };
  db.chats[chatId] = chat;
  db.chatMembers[chatId] = [req.user.username, userId];
  db.messages[chatId] = [];
  res.json(chat);
});

// ─── CHANNELS ────────────────────────────────────────────────────────────────
app.post('/channels', authMiddleware, (req, res) => {
  const { name, description } = req.body;
  if (!name) return res.status(400).json({ message: 'Введите название' });
  const chatId = uuidv4();
  const channel = {
    id: chatId,
    type: 'channel',
    name,
    description: description || '',
    avatar: null,
    lastMessage: null,
    unreadCount: 0,
    createdAt: new Date().toISOString(),
  };
  db.chats[chatId] = channel;
  db.chatMembers[chatId] = [req.user.username];
  db.messages[chatId] = [];
  res.json(channel);
});

// ─── MESSAGES ────────────────────────────────────────────────────────────────
app.get('/chats/:chatId/messages', authMiddleware, (req, res) => {
  const { chatId } = req.params;
  const members = db.chatMembers[chatId] || [];
  if (!members.includes(req.user.username)) {
    return res.status(403).json({ message: 'Нет доступа' });
  }
  res.json(db.messages[chatId] || []);
});

app.post('/chats/:chatId/messages', authMiddleware, (req, res) => {
  const { chatId } = req.params;
  const members = db.chatMembers[chatId] || [];
  if (!members.includes(req.user.username)) {
    return res.status(403).json({ message: 'Нет доступа' });
  }
  const sender = db.users[req.user.username];
  const msg = {
    id: uuidv4(),
    chatId,
    content: req.body.content || '',
    attachments: req.body.attachments || [],
    sender: safeUser(sender),
    createdAt: new Date().toISOString(),
  };
  if (!db.messages[chatId]) db.messages[chatId] = [];
  db.messages[chatId].push(msg);

  // Обновляем lastMessage в чате
  if (db.chats[chatId]) {
    db.chats[chatId].lastMessage = msg;
  }

  // Рассылаем по WebSocket всем участникам чата
  broadcastToChat(chatId, { type: 'message', data: msg });

  res.json(msg);
});

// ─── WEBSOCKET ───────────────────────────────────────────────────────────────
const wsClients = new Map(); // username -> ws

wss.on('connection', (ws, req) => {
  const url = new URL(req.url, `http://localhost`);
  const token = url.searchParams.get('token');

  let username = null;
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    username = decoded.username;
    wsClients.set(username, ws);
    console.log(`WS подключился: ${username}`);
  } catch {
    ws.close();
    return;
  }

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'typing' && msg.data?.chatId) {
        broadcastToChat(msg.data.chatId, { type: 'typing', data: { ...msg.data, username } }, username);
      }
    } catch {}
  });

  ws.on('close', () => {
    if (username) wsClients.delete(username);
  });
});

function broadcastToChat(chatId, payload, excludeUsername = null) {
  const members = db.chatMembers[chatId] || [];
  members.forEach(member => {
    if (member === excludeUsername) return;
    const clientWs = wsClients.get(member);
    if (clientWs && clientWs.readyState === WebSocket.OPEN) {
      clientWs.send(JSON.stringify(payload));
    }
  });
}

// ─── Health check ─────────────────────────────────────────────────────────────
app.get('/', (req, res) => res.json({ status: 'ok', message: 'Telegram Clone API' }));

// ─── Запуск ───────────────────────────────────────────────────────────────────
server.listen(PORT, () => {
  console.log(`✅ Сервер запущен на порту ${PORT}`);
});
