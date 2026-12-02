export type Query = {
    cursor: number;
    status: string | undefined;
    limit: number;
    batchSize: number;
};

export type Order = {
    id: number;
    customer: string;
    product: string;
    quantity: number;
    amount: number;
    status: string;
    createdAt: string;
};

export type Batch = {
    rows: Order[];
    nextCursor: number | null;
    prevCursor?: number | null;
};

export type Streams = Map<string, AbortController>;
export type Reply = (type: string, payload?: unknown) => Promise<void>;
export type Handler = (context: {
    id: string;
    payload: any;
    reply: Reply;
    streams: Streams;
}) => Promise<void>;
