import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import type { Batch, Order, Query } from './types.ts';

const dataFile = new URL('../../data/orders.ndjson', import.meta.url);
const dataSize = await stat(dataFile)
    .then((stat) => stat.size)
    .catch(() => {
        console.error('Missing data/orders.ndjson. Generate it with: node data/generate.ts');
        return process.exit(1);
    });

// Reads order batches from the NDJSON file based on the provided query parameters.
// It yields batches of orders until the specified limit is reached or there are no more orders to read.
export async function* readOrderBatches(query: Query): AsyncGenerator<Batch> {
    const start = Math.max(query.cursor - 1, 0);
    const input = createReadStream(dataFile, { start });
    const lines = createInterface({ input });

    let position = start;
    let alignedToLine = start === 0;
    let matched = 0;
    let rows: Batch['rows'] = [];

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
