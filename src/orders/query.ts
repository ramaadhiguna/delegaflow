// Returns a positive integer or a fallback value to prevent negative or non-integer values from being used in queries.
export const positiveNumber = (value: unknown, fallback: number, max: number) => {
    const number = Number(value);
    return Number.isSafeInteger(number) && number > 0 ? Math.min(number, max) : fallback;
};

// Returns a base query object with validated cursor and status values, ensuring that the cursor is a positive integer and the status is a string if provided.
export const baseQuery = (input: any) => ({
    cursor: positiveNumber(input?.cursor, 0, Number.MAX_SAFE_INTEGER),
    status: typeof input?.status === 'string' ? input.status : undefined,
});
