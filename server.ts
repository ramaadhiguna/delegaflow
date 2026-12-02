import express from 'express';
import { WebSocketServer } from 'ws';

const app = express();
const port = process.env.PORT || 3000;

const server = app.listen(port, () => {
    console.log(`Server is running on port ${port}`);
});

app.get('/', (req, res) => {
    res.send('Hello, World!');
});

const wss = new WebSocketServer({ server, path: '/ws' });
wss.on('connection', (ws: WebSocket) => {
    try {
        ws.onmessage = (event) => {
            ws.send(JSON.parse(event.data).type);
        };
    } catch (error) {
        console.error('Error occurred while handling WebSocket message:', error);
    }
});
