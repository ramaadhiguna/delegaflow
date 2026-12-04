import express from 'express';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { pipeline } from 'node:stream/promises';
import { WebSocketServer, type RawData, type WebSocket } from 'ws';

type Order = {
    id: number;
    customer: string;
    product: string;
    quantity: number;
    amount: number;
    status: string;
    createdAt: string;
};
type Query = { cursor: number; status: string | undefined; limit: number; batchSize: number };
type Batch = { rows: Order[]; nextCursor: number | null };
type Streams = Map<string, AbortController>;
type Reply = (type: string, payload?: unknown) => Promise<void>;
type Handler = (context: {
    id: string;
    payload: any;
    reply: Reply;
    streams: Streams;
}) => Promise<void>;

const port = Number(process.env.PORT) || 3001;
const dataFile = new URL('./data/orders.ndjson', import.meta.url);
const dataSize = await stat(dataFile)
    .then((info) => info.size)
    .catch(() => {
        console.error('Missing data/orders.ndjson. Generate it with: node data/generate.ts');
        return process.exit(1);
    });

const positiveInt = (value: unknown, fallback: number, max = Number.MAX_SAFE_INTEGER) => {
    const number = Number(value);
    return Number.isSafeInteger(number) && number > 0 ? Math.min(number, max) : fallback;
};

const baseQuery = (input: any) => ({
    cursor: positiveInt(input?.cursor, 0),
    status: typeof input?.status === 'string' ? input.status : undefined,
});

async function* readOrderBatches(query: Query): AsyncGenerator<Batch> {
    const start = Math.max(query.cursor - 1, 0);
    const input = createReadStream(dataFile, { start });
    const lines = createInterface({ input });
    let position = start;
    let alignedToLine = start === 0;
    let matched = 0;
    let rows: Order[] = [];

    try {
        for await (const line of lines) {
            position += Buffer.byteLength(line) + 1;
            if (!alignedToLine) {
                alignedToLine = true;
                continue;
            }
            if (!line) continue;

            const order: Order = JSON.parse(line);
            if (query.status && order.status !== query.status) continue;

            rows.push(order);
            matched++;
            if (rows.length === query.batchSize || matched === query.limit) {
                yield { rows, nextCursor: position < dataSize ? position : null };
                rows = [];
            }
            if (matched === query.limit) return;
        }
        if (rows.length) yield { rows, nextCursor: null };
    } finally {
        lines.close();
        input.destroy();
    }
}

const ignoreClientDisconnect = (error: { code?: string }) => {
    if (error.code !== 'ERR_STREAM_PREMATURE_CLOSE') throw error;
};

const app = express();

app.get('/orders', async (req, res) => {
    const limit = positiveInt(req.query.limit, 100, 1000);
    const query = { ...baseQuery(req.query), limit, batchSize: limit };
    for await (const batch of readOrderBatches(query)) {
        res.json(batch);
        return;
    }
    res.json({ rows: [], nextCursor: null });
});

app.get('/orders/export', async (req, res) => {
    const query = {
        ...baseQuery(req.query),
        limit: positiveInt(req.query.limit, Infinity),
        batchSize: 1000,
    };
    const toNdjson = async function* () {
        for await (const batch of readOrderBatches(query)) {
            yield batch.rows.map((order) => JSON.stringify(order) + '\n').join('');
        }
    };
    res.type('application/x-ndjson');
    await pipeline(toNdjson, res).catch(ignoreClientDisconnect);
});

const send = (ws: WebSocket, message: object) =>
    new Promise<void>((resolve, reject) => {
        if (ws.readyState !== ws.OPEN) return resolve();
        ws.send(JSON.stringify(message), (error) => (error ? reject(error) : resolve()));
    });

const streamOrders: Handler = async ({ id, payload, reply, streams }) => {
    if (streams.has(id)) return reply('error', { message: `Stream "${id}" is already running` });

    const controller = new AbortController();
    streams.set(id, controller);
    const query: Query = {
        ...baseQuery(payload),
        limit: positiveInt(payload?.limit, Infinity),
        batchSize: positiveInt(payload?.batchSize, 1000, 5000),
    };
    const startedAt = Date.now();
    let sent = 0;

    try {
        for await (const batch of readOrderBatches(query)) {
            if (controller.signal.aborted) break;
            await reply('batch', batch);
            sent += batch.rows.length;
        }
        await reply(controller.signal.aborted ? 'cancelled' : 'end', {
            rows: sent,
            ms: Date.now() - startedAt,
        });
    } finally {
        streams.delete(id);
    }
};

const cancelStream: Handler = async ({ id, reply, streams }) => {
    const controller = streams.get(id);
    if (!controller) return reply('error', { message: `No running stream "${id}"` });
    controller.abort();
};

const routes = new Map<string, Handler>([
    ['orders.stream', streamOrders],
    ['cancel', cancelStream],
]);

const parseMessage = (raw: RawData) => {
    try {
        const message = JSON.parse(String(raw));
        return typeof message?.type === 'string' && typeof message?.id === 'string'
            ? message
            : null;
    } catch {
        return null;
    }
};

const handleMessage = async (ws: WebSocket, streams: Streams, raw: RawData) => {
    const message = parseMessage(raw);
    if (!message) {
        return send(ws, {
            type: 'error',
            payload: { message: 'Expected JSON like {"type": "...", "id": "...", "payload": {}}' },
        });
    }

    const reply: Reply = (type, payload) => send(ws, { type, id: message.id, payload });
    const handler = routes.get(message.type);
    if (!handler) return reply('error', { message: `Unknown type "${message.type}"` });

    try {
        await handler({ id: message.id, payload: message.payload, reply, streams });
    } catch (error) {
        console.error(`WS ${message.type} failed:`, error);
        await reply('error', { message: 'Request failed' });
    }
};

const server = app.listen(port, () => {
    console.log(`HTTP http://localhost:${port}  WS ws://localhost:${port}/ws`);
});

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 });

wss.on('connection', (ws) => {
    const streams: Streams = new Map();
    ws.on('close', () => streams.forEach((controller) => controller.abort()));
    ws.on('message', (raw) => {
        handleMessage(ws, streams, raw).catch((error) =>
            console.error('WS message failed:', error),
        );
    });
});
