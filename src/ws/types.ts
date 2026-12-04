export type Streams = Map<string, AbortController>;
export type Reply = (type: string, payload?: unknown) => Promise<void>;
export type HandlerContext = {
    id: string;
    payload: any;
    reply: Reply;
    streams: Streams;
};
export type Handler = (context: HandlerContext) => Promise<void>;
