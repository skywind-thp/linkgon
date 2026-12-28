export const CODE_REGEX: RegExp;
export const CLIENT_ID_REGEX: RegExp;
export const RESERVED_CODES: Set<string>;
export function isPrivateOrLocalHost(hostname: string): boolean;
export function isSafeHttpUrl(value: string): boolean;
export function normalizeUrl(raw: string): string | null;
export function extractReferrerHost(refererHeader?: string): string;
export function getDateKey(date?: Date): string;
export function sanitizeCodeKeyForField(host: string): string;
