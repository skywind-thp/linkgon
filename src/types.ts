export interface ShortLink {
  id: string;
  code: string;
  originalUrl: string;
  title?: string;
  isActive: boolean;
  permanent?: boolean;
  clickCount: number;
  dailyClicks?: Record<string, number>;
  referrerCounts?: Record<string, number>;
  createdAt?: number | null;
  updatedAt?: number | null;
  lastClickedAt?: number | null;
}

export type AliasStatus = 'idle' | 'checking' | 'available' | 'taken' | 'invalid' | 'reserved';
