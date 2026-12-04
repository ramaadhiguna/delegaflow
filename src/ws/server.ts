import type { RawData, WebSocket } from 'ws';
import type { Handler, Reply, Streams } from './types.ts';
import { cancelStream, parseMessage, send, streamOrders } from './helper.ts';

// Define a map of routes that associates message types with their corresponding handler functions.
// This allows for easy routing of incoming WebSocket messages to the appropriate handler based on the message type.
const routes = new Map<string, Handler>([
    ['orders.stream', streamOrders],
    ['cancel', cancelStream],
]);

// Handles incoming WebSocket messages by parsing the message, determining the appropriate handler based on the message type, and executing the handler with the provided context.
export const handleMessage = async (ws: WebSocket, streams: Streams, raw: RawData) => {
    const message = parseMessage(raw);
    if (!message) {
        return ws.send(
            JSON.stringify({
                type: 'error',
                payload: {
                    message: 'Expected JSON like {"type": "...", "id": "...", "payload": {}}',
                },
            }),
        );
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
