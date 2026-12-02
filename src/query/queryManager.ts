import { createReadStream } from 'node:fs';
import type { Batch, Handler, Query } from './types.ts';
import { dataFile, dataSize } from '../fileManager.ts';
import { createInterface } from 'node:readline';
import type { RawData } from 'ws';

// Returns a positive integer or a fallback value to prevent negative or non-integer values from being used in queries.
const positiveNumber = (value: number, fallback: number, max: number) => {
    const number = Number(value);
    return Number.isSafeInteger(number) && number > 0 ? Math.min(number, max) : fallback;
};

// Returns a base query object with validated cursor and status values, ensuring that the cursor is a positive integer and the status is a string if provided.
const baseQuery = (input: any) => ({
    cursor: positiveNumber(input?.cursor, 0, Number.MAX_SAFE_INTEGER),
    status: typeof input?.status === 'string' ? input.status : undefined,
});

// Ignore premature close errors when the client disconnects before the server finishes sending data.
const ignorePrematureClose = (error: { code?: string }) => {
    if (error.code !== 'ERR_STREAM_PREMATURE_CLOSE') throw error;
};

// Sends a JSON message over a WebSocket connection, ensuring that the connection is open before attempting to send the message
// If the WebSocket is not open, it rejects the promise with an error.
const send = (ws: WebSocket, message: object) => {
    new Promise<void>((resolve, reject) => {
        if (ws.readyState !== ws.OPEN) return reject(new Error('WebSocket is not open'));
        ws.send(JSON.stringify(message));
        resolve();
    });
};

// Cancels an ongoing stream by aborting the associated AbortController and removing it from the streams map.
const cancelStream = (streams: Map<string, AbortController>, id: string) => {
    const controller = streams.get(id);
    if (controller) {
        controller.abort();
        streams.delete(id);
    }
};

const parseMessage = (raw: RawData) => {
    try {
        return JSON.parse(raw.toString());
    } catch (error) {
        throw new Error('Invalid JSON in message');
    }
};

async function* readOrderBatches(query: Query): AsyncGenerator<Batch> {
    // Calculate the starting position for reading the file based on the provided cursor. ensuring it is not negative.
    const start = Math.max(query.cursor - 1, 0);
    const input = createReadStream(dataFile, { start });
    const lines = createInterface({ input });

    // Initialize variables to track the current position in the file.
    // whether the reading is aligned to a line, the number of matched orders, and the rows of orders to be returned in batches.
    let position = start;
    let alignedToLine = start === 0;
    let matched = 0;
    let rows: Batch['rows'] = [];

    try {
        for await (const line of lines) {
            // Update the current position in the file by adding the length of the line plus one for the newline character.
            position += line.length + 1;

            // If the reading is not aligned to a line, skip the first line and set alignedToLine to true for subsequent iterations.
            if (!alignedToLine) {
                alignedToLine = true;
                continue;
            }
            if (!line) continue;

            // Parse the line as an order and add it to the rows array.
            // Increment the matched count to keep track of how many orders have been processed.
            const order = JSON.parse(line);
            rows.push(order);
            matched++;

            if (rows.length === query.batchSize || matched === query.limit) {
                // If the number of rows reaches the batch size or the matched count reaches the limit, yield a batch of orders.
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

async function streamOrders({
    id,
    payload,
    reply,
    streams,
}: {
    id: string;
    payload: any;
    reply: (type: string, payload?: unknown) => Promise<void>;
    streams: Map<string, AbortController>;
}) {
    // Check if a stream with the given ID is already running. If it is, send an error reply and return early to prevent duplicate streams.
    if (streams.has(id)) return reply('error', { message: `Stream "${id}" is already running` });

    // Create a new AbortController to manage the lifecycle of the stream.
    // This allows the stream to be aborted if needed, for example, if the client disconnects or if the server needs to stop the stream for any reason.
    const controller = new AbortController();
    streams.set(id, controller);

    // Construct a query object based on the provided payload.
    // Ensuring that the limit and batchSize are positive integers within specified bounds.
    const query: Query = {
        ...baseQuery(payload),
        limit: positiveNumber(payload?.limit, 100, 1000),
        batchSize: positiveNumber(payload?.batchSize, 100, 1000),
    };
    const startedAt = Date.now();
    let sent = 0;

    try {
        // Iterate over the batches of orders returned by the readOrderBatches generator function.
        for await (const batch of readOrderBatches(query)) {
            // If the stream has been aborted, break out of the loop to stop processing further batches.
            if (controller.signal.aborted) break;

            // Send the current batch of orders to the client using the reply function.
            await reply('batch', batch);
            sent += batch.rows.length;
        }

        // After processing all batches, send a final reply indicating whether the stream was completed or aborted.
        // Along with the total number of orders sent and the duration of the stream.
        await reply(controller.signal.aborted ? 'aborted' : 'completed', {
            sent,
            duration: Date.now() - startedAt,
        });
    } finally {
        streams.delete(id);
    }
}
