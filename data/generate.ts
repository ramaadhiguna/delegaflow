import { createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';

const total = Number(process.argv[2]) || 5_000_000;
const linesPerChunk = 10_000;
const file = new URL('./orders.ndjson', import.meta.url);
const statuses = ['paid', 'pending', 'shipped', 'cancelled'];
const products = [
    { name: 'keyboard', price: 49.99 },
    { name: 'mouse', price: 19.99 },
    { name: 'monitor', price: 189 },
    { name: 'laptop', price: 1299 },
    { name: 'headset', price: 79.5 },
    { name: 'webcam', price: 59.9 },
    { name: 'desk', price: 349 },
    { name: 'chair', price: 229 },
];
const firstOrderAt = Date.parse('2025-01-01T00:00:00.000Z');

const pick = <T>(items: T[]) => items[Math.floor(Math.random() * items.length)]!;

async function* orderLines() {
    for (let from = 1; from <= total; from += linesPerChunk) {
        const to = Math.min(from + linesPerChunk - 1, total);
        let chunk = '';
        for (let id = from; id <= to; id++) {
            const product = pick(products);
            const quantity = 1 + Math.floor(Math.random() * 5);
            const customer = 1 + Math.floor(Math.random() * 50_000);
            chunk +=
                JSON.stringify({
                    id,
                    customer: `customer-${String(customer).padStart(5, '0')}`,
                    product: product.name,
                    quantity,
                    amount: Math.round(product.price * quantity * 100) / 100,
                    status: pick(statuses),
                    createdAt: new Date(firstOrderAt + id * 6_000).toISOString(),
                }) + '\n';
        }
        yield chunk;
    }
}

const startedAt = Date.now();
await pipeline(orderLines, createWriteStream(file));
console.log(`Wrote ${total} orders to ${file.pathname} in ${Date.now() - startedAt} ms`);
