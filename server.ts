import express from 'express';
import { WebSocketServer } from 'ws';
import type { Streams } from './src/ws/types.ts';
import { handleMessage } from './src/ws/server.ts';
import { port } from './serverConfig.ts';
import { createOrdersRouter } from './src/orders/routes.ts';
import { createAuthRouter } from './src/auth/routes.ts';
import { requireAuth, tokenVerifier } from './src/auth/token.ts';
import { workerPool } from './src/workers/pool.ts';

const app = express();

const server = app.listen(port, () => {
    console.log(
        `Server is running on port ${port}`,
        `WebSocket endpoint: ws://localhost:${port}/ws`,
    );
});
const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });

let shuttingDown = false;

app.use((req, res, next) => {
    if (shuttingDown) res.set('Connection', 'close');
    res.set(
        'X-Served-By',
        `instance-${process.env.NODE_APP_INSTANCE ?? 'standalone'}/pid-${process.pid}`,
    );
    next();
});

app.get('/healthz', (req, res) => {
    res.status(shuttingDown ? 503 : 200).send(shuttingDown ? 'shutting down' : 'ok');
});

app.use('/orders', requireAuth, createOrdersRouter());
app.use('/auth', createAuthRouter());

server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '', 'http://localhost');
    const token = url.searchParams.get('token');
    const username = url.pathname === '/ws' && token ? tokenVerifier('access', token) : null;

    if (!username) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});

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

const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    wss.clients.forEach((ws) => ws.close(1001, 'Server restarting'));
    setTimeout(() => {
        server.close(async () => {
            await workerPool.close();
            process.exit(0);
        });
    }, 1000);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
