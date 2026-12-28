import type { Timestamp } from 'firebase/firestore';

export interface ShortLink {
  id: string;
  code: string;
  originalUrl: string;
  title?: string;
  ownerId: string;
  isActive: boolean;
  clickCount: number;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
  lastClickedAt?: Timestamp | null;
}

export type AliasStatus = 'idle' | 'checking' | 'available' | 'taken' | 'invalid' | 'reserved';
