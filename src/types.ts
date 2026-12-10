export type AppLanguage = 'en' | 'ha';
export type StudioId =
  | 'home'
  | 'chat'
  | 'photo'
  | 'code'
  | 'music'
  | 'video'
  | 'account'
  | 'admin';

export interface UserProfile {
  id: number;
  uid: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  authProvider: string;
  role: 'user' | 'admin' | string;
  plan: 'free' | 'premium' | string;
  subscriptionStatus: string;
  dailyQuotaOverride: number | null;
  createdAt: string;
}

export interface UserSettings {
  id: number;
  userId: number;
  language: AppLanguage;
  theme: 'dark' | 'light';
  voiceOutputEnabled: boolean;
  preferredVoice: string;
  defaultChatModel: string;
  githubUsername: string | null;
}

export interface QuotaInfo {
  usedToday: number;
  limit: number;
}

export interface ConversationItem {
  id: number;
  title: string;
  language: AppLanguage;
  model: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessageItem {
  id: number;
  conversationId: number;
  role: 'user' | 'assistant';
  content: string;
  attachmentName: string | null;
  attachmentMime: string | null;
  modelUsed: string | null;
  createdAt: string;
}

export interface GeneratedImageItem {
  id: number;
  prompt: string;
  mode: string;
  aspectRatio: string;
  resolution: string;
  modelUsed: string;
  imageDataUrl: string;
  createdAt: string;
}

export interface ProjectFileItem {
  path: string;
  language: string;
  content: string;
}

export interface SavedProjectItem {
  id: number;
  name: string;
  studioType: 'code' | 'music' | 'video';
  description: string;
  filesJson: ProjectFileItem[];
  metadataJson: Record<string, unknown>;
  githubRepo: string | null;
  createdAt: string;
  updatedAt: string;
}
