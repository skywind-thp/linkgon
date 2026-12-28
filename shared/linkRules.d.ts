export const CODE_REGEX: RegExp;
export const CLIENT_ID_REGEX: RegExp;
export const MAX_REFERRER_KEYS: number;
export const MAX_TAGS: number;
export const MAX_TAG_LENGTH: number;
export const MAX_BULK_URLS: number;
export const VN_TIMEZONE: string;
export const RESERVED_CODES: Set<string>;
export function isBotUserAgent(userAgent?: string): boolean;
export function detectDeviceType(userAgent?: string): 'mobile' | 'tablet' | 'desktop';
export function isPrivateOrLocalHost(hostname: string): boolean;
export function isSafeHttpUrl(value: string): boolean;
export function normalizeUrl(raw: string): string | null;
export function appendUtmParams(
  rawUrl: string,
  utm?: { source?: string; medium?: string; campaign?: string }
): string | null;
export function extractReferrerHost(refererHeader?: string): string;
export function resolveReferrerKey(rawHost: string, existingReferrers?: Record<string, number>): string;
export function getDateKey(date?: Date): string;
export function normalizeTags(raw: string | string[] | undefined): string[];
export function parseBulkUrls(raw: string): string[];
