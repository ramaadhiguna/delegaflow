import express from 'express';
import { WebSocketServer } from 'ws';
import type { Streams } from './src/ws/types.ts';
import { handleMessage } from './src/ws/server.ts';
import { port } from './serverConfig.ts';
import { createOrdersRouter } from './src/orders/routes.ts';

const app = express();

const server = app.listen(port, () => {
    console.log(
        `Server is running on port ${port}`,
        `WebSocket endpoint: ws://localhost:${port}/ws`,
    );
});
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 });

app.use('/orders', createOrdersRouter());

wss.on('connection', (ws) => {
    const streams: Streams = new Map();
    ws.on('close', () => streams.forEach((controller) => controller.abort()));
    ws.on('error', (error) => console.error('WS connection error:', error.message));
    ws.on('message', async (raw) => {
        try {
            await handleMessage(ws, streams, raw);
        } catch (error) {
            console.error('WS message failed:', error);
        }
    });
});
