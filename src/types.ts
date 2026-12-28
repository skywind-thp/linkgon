export interface ShortLink {
  id: string;
  code: string;
  originalUrl: string;
  title?: string;
  tags?: string[];
  isActive: boolean;
  permanent?: boolean;
  hasPassword?: boolean;
  clickCount: number;
  dailyClicks?: Record<string, number>;
  referrerCounts?: Record<string, number>;
  deviceCounts?: Record<string, number>;
  createdAt?: number | null;
  updatedAt?: number | null;
  lastClickedAt?: number | null;
}

export type AliasStatus = 'idle' | 'checking' | 'available' | 'taken' | 'invalid' | 'reserved';
export type SortOption = 'newest' | 'most_clicks' | 'last_clicked' | 'oldest';
