export interface UserPreferences {
  theme?: 'light' | 'dark';
  streamOutput?: boolean;
  selectedModel?: string;
  temperature?: number;
  reasoningDepth?: 'disabled' | 'standard' | 'deep';
  embeddingModel?: string;
  similarityThreshold?: number;
  topKChunks?: number;
  hybridSearch?: boolean;
  zeroDataRetention?: boolean;
  [key: string]: unknown;
}

export interface SaveUserRequest {
  id: number;
  name: string;
  lastName: string;
  dni: string;
  role: string;
  email: string;
  department: string;
  avatarInitials: string;
  avatarUrl: string;
  status: string;
  tokensQuota: number;
  quotaPercent: number;
  permissions: string[];
  preferences: UserPreferences;
}

export interface AppUser extends SaveUserRequest {
  tokensUsed: number;
}

export interface UserListItem {
  id: number;
  name: string;
  role: string;
  email: string;
  department: string;
  status: string;
}

export interface UserProfileApiResponse {
  id?: number;
  name: string;
  lastName?: string;
  dni?: string;
  role: string;
  email: string;
  department: string;
  avatarInitials?: string;
  avatarUrl?: string;
  status: string;
  tokensQuota?: number;
  quotaPercent?: number;
  tokensUsed?: number;
  permissions?: string[] | string;
  preferences?: UserPreferences | string;
}

export interface SaveUserValidationError {
  detail: Array<{
    loc: Array<string | number>;
    msg: string;
    type: string;
    input?: unknown;
    ctx?: Record<string, unknown>;
  }>;
}

export interface SaveUserResult {
  success: boolean;
  user: AppUser;
  message?: string;
  error?: string;
}
