const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const multer = require('multer');
const fs = require('fs');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
    cors: { origin: "*", methods: ["GET", "POST"] }
});

const uploadDir = path.join(__dirname, 'public', 'uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(uploadDir));

const upload = multer({ dest: uploadDir + '/' });

const dbFile = path.join(__dirname, 'database.json');
function readDB() {
    if (!fs.existsSync(dbFile)) return { users: [], messages: [] };
    try { return JSON.parse(fs.readFileSync(dbFile, 'utf8')); } 
    catch (e) { return { users: [], messages: [] }; }
}
function writeDB(data) {
    fs.writeFileSync(dbFile, JSON.stringify(data, null, 2), 'utf8');
}
if (!fs.existsSync(dbFile)) writeDB({ users: [], messages: [] });

const onlineUsers = {};

app.post('/upload', upload.single('image'), (req, res) => {
    if (!req.file) return res.status(400).json({ error: '没有上传文件' });
    res.json({ url: `/uploads/${path.basename(req.file.path)}` });
});

io.on('connection', (socket) => {
    socket.on('login', (data) => {
        const { username, password, displayName } = data;
        let db = readDB();
        let user = db.users.find(u => u.username === username);
        if (user) {
            if (user.password === password) {
                socket.username = username;
                onlineUsers[username] = socket.id;
                socket.emit('login success', { username, displayName: user.display_name });
                io.emit('update users', Object.keys(onlineUsers));
            } else {
                socket.emit('login fail', '密码错误！');
            }
        } else {
            db.users.push({ username, password, display_name: displayName || username });
            writeDB(db);
            socket.username = username;
            onlineUsers[username] = socket.id;
            socket.emit('login success', { username, displayName: displayName || username });
            io.emit('update users', Object.keys(onlineUsers));
        }
    });

    socket.on('send message', (data) => {
        const { sender, recipient, type, text } = data;
        let db = readDB();
        const newMsg = {
            id: Date.now(),
            sender,
            recipient: recipient || 'all',
            type: type || 'text',
            text,
            timestamp: new Date().toISOString()
        };
        db.messages.push(newMsg);
        writeDB(db);

        if (recipient === 'all') {
            io.emit('new message', newMsg);
        } else {
            const targetSocketId = onlineUsers[recipient];
            if (targetSocketId) {
                io.to(targetSocketId).emit('new message', newMsg);
            }
            socket.emit('new message', newMsg);
        }
    });

    socket.on('get history', () => {
        let db = readDB();
        socket.emit('history messages', db.messages.slice(-150));
    });

    socket.on('disconnect', () => {
        if (socket.username) {
            delete onlineUsers[socket.username];
            io.emit('update users', Object.keys(onlineUsers));
        }
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Cloud server running on port ${PORT}`);
});