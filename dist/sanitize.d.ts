/**
 * Sanitization helpers for trajectory state persistence and display.
 */
type SanitizeOptions = {
    maxDepth?: number;
    maxArrayLength?: number;
    maxObjectKeys?: number;
    maxStringLength?: number;
};
export declare function truncateText(value: string, maxLength?: number): string;
export declare function sanitizeForStorage(value: unknown, options?: SanitizeOptions): unknown;
export declare function safeJsonStringify(value: unknown, options?: SanitizeOptions): string;
export declare function summarizeForDisplay(value: unknown, maxLength?: number): string;
export {};
//# sourceMappingURL=sanitize.d.ts.map