import type { RawData, WebSocket } from 'ws';
import { baseQuery, positiveNumber } from '../orders/query.ts';
import { readOrderBatches } from '../orders/reader.ts';
import type { Query } from '../orders/types.ts';
import type { Handler } from './types.ts';

// Sends a JSON message over a WebSocket connection, ensuring that the connection is open before attempting to send the message
// If the WebSocket is not open, it rejects the promise with an error.
export const send = (ws: WebSocket, message: object) =>
    new Promise<void>((resolve, reject) => {
        if (ws.readyState !== ws.OPEN) return reject(new Error('WebSocket is not open'));
        ws.send(JSON.stringify(message), (error) => (error ? reject(error) : resolve()));
    });

// Cancels an ongoing stream by aborting its AbortController. The stream removes itself from the streams map when it stops.
export const cancelStream: Handler = async ({ id, streams }) => {
    const controller = streams.get(id);
    if (controller) controller.abort();
};

// Parses a raw WebSocket message into a JSON object. If the message is not valid JSON, it returns null.
export const parseMessage = (raw: RawData) => {
    try {
        const message = JSON.parse(raw.toString());
        return typeof message?.type === 'string' && typeof message?.id === 'string'
            ? message
            : null;
    } catch (error) {
        return null;
    }
};

// Streams orders in batches based on the provided query parameters. It validates the query, reads order batches, and sends them to the client.
export const streamOrders: Handler = async ({ id, payload, reply, streams }) => {
    if (streams.has(id)) return reply('error', { message: `Stream "${id}" is already running` });

    const controller = new AbortController();
    streams.set(id, controller);
    const query: Query = {
        ...baseQuery(payload),
        limit: positiveNumber(payload?.limit, Infinity, Number.MAX_SAFE_INTEGER),
        batchSize: positiveNumber(payload?.batchSize, 100, 1000),
    };
    const startedAt = Date.now();
    let sent = 0;

    try {
        for await (const batch of readOrderBatches(query)) {
            if (controller.signal.aborted) break;
            await reply('batch', batch);
            sent += batch.rows.length;
        }

        await reply(controller.signal.aborted ? 'aborted' : 'completed', {
            sent,
            duration: Date.now() - startedAt,
        });
    } finally {
        streams.delete(id);
    }
};
