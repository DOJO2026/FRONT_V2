import { Injectable, computed, signal } from '@angular/core';
import { environment } from '../../../environments/environment';
import {
  AppUser,
  SaveUserRequest,
  SaveUserResult,
  SaveUserValidationError,
  UserListItem,
  UserPreferences,
  UserProfileApiResponse
} from '../models/user.model';

const USER_STORAGE_KEY = 'dojo_active_user_v1';

const DEFAULT_USER: AppUser = {
  id: 0,
  name: 'Diego',
  lastName: 'Bueno',
  dni: '',
  role: 'Arquitecto Cloud & DevOps · DOJO 2.0',
  email: 'diego.bueno@dojo.corp',
  department: 'Infraestructura, Cloud & Sistemas TI',
  avatarInitials: 'DB',
  avatarUrl: '',
  status: 'active',
  tokensUsed: 42350,
  tokensQuota: 100000,
  quotaPercent: 42,
  permissions: [
    'infra:read',
    'infra:diagnose',
    'cluster:inspect',
    'incidents:create',
    'incidents:mitigate',
    'telemetry:export',
    'rag:query'
  ],
  preferences: {
    theme: 'light',
    streamOutput: true,
    selectedModel: 'gemini-1.5-pro',
    temperature: 0.2,
    reasoningDepth: 'standard',
    embeddingModel: 'text-embedding-004',
    similarityThreshold: 0.82,
    topKChunks: 8,
    hybridSearch: true,
    zeroDataRetention: true
  }
};

@Injectable({
  providedIn: 'root'
})
export class UserService {
  readonly user = signal<AppUser>(this.loadInitialUser());
  readonly isSaving = signal<boolean>(false);
  readonly saveError = signal<string | null>(null);
  readonly saveSuccessMessage = signal<string | null>(null);

  // Users directory (GET /api/v1/list/usuarios)
  readonly usersList = signal<UserListItem[]>([]);
  readonly isLoadingUsers = signal<boolean>(false);
  readonly usersListError = signal<string | null>(null);

  // User profile lookup (GET /api/v1/estados/usuarios/{search})
  readonly searchedProfile = signal<AppUser | null>(null);
  readonly isSearchingProfile = signal<boolean>(false);
  readonly searchProfileError = signal<string | null>(null);
  readonly lastSearchQuery = signal<string>('');

  readonly userId = computed(() => this.user().id);

  readonly fullName = computed(() => {
    const current = this.user();
    return [current.name, current.lastName].map((part) => part?.trim()).filter(Boolean).join(' ') || 'Usuario DOJO';
  });

  readonly presenceStatus = computed<'online' | 'busy' | 'offline'>(() => {
    const status = (this.user().status || '').toLowerCase();
    if (status === 'busy' || status === 'ocupado') return 'busy';
    if (status === 'inactive' || status === 'offline' || status === 'disabled') return 'offline';
    return 'online';
  });

  updateLocalUser(partial: Partial<AppUser>): void {
    this.user.update((current) => {
      const next: AppUser = {
        ...current,
        ...partial,
        permissions: partial.permissions ? [...partial.permissions] : current.permissions,
        preferences: partial.preferences
          ? { ...current.preferences, ...partial.preferences }
          : current.preferences
      };
      next.avatarInitials = partial.avatarInitials?.trim()
        ? partial.avatarInitials.trim().toUpperCase()
        : this.computeInitials(next.name, next.lastName);
      next.quotaPercent = this.computeQuotaPercent(next.tokensUsed, next.tokensQuota, partial.quotaPercent);
      this.persistLocalUser(next);
      return next;
    });
  }

  updatePreferences(preferences: Partial<UserPreferences>): void {
    this.user.update((current) => {
      const next: AppUser = {
        ...current,
        preferences: {
          ...current.preferences,
          ...preferences
        }
      };
      this.persistLocalUser(next);
      return next;
    });
  }

  clearSaveFeedback(): void {
    this.saveError.set(null);
    this.saveSuccessMessage.set(null);
  }

  setActiveUser(nextUser: AppUser): void {
    this.user.set(nextUser);
    this.persistLocalUser(nextUser);
  }

  async loadUsersList(): Promise<UserListItem[]> {
    this.isLoadingUsers.set(true);
    this.usersListError.set(null);

    try {
      const response = await fetch(`${environment.apiBaseUrl}/api/v1/list/usuarios`, {
        method: 'GET',
        headers: { 'Accept': 'application/json' }
      });

      if (!response.ok) {
        throw new Error(await this.parseErrorMessage(response, 'No fue posible cargar la lista de usuarios'));
      }

      const payload = await response.json() as
        | UserListItem[]
        | { data?: UserListItem[]; usuarios?: UserListItem[]; users?: UserListItem[] };

      const rawList = Array.isArray(payload)
        ? payload
        : payload?.data || payload?.usuarios || payload?.users || [];

      const normalized = rawList.map((item) => ({
        id: Number(item.id) || 0,
        name: item.name || 'Usuario sin nombre',
        role: item.role || 'Sin rol asignado',
        email: item.email || '',
        department: item.department || 'General',
        status: item.status || 'active'
      }));

      this.usersList.set(normalized);
      return normalized;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Error al obtener la lista de usuarios.';
      this.usersListError.set(message);
      return [];
    } finally {
      this.isLoadingUsers.set(false);
    }
  }

  async searchUserProfile(search: string, fallbackId?: number): Promise<AppUser | null> {
    const query = search.trim();
    if (!query) {
      this.searchProfileError.set('Ingresa un nombre o DNI para buscar.');
      return null;
    }

    this.isSearchingProfile.set(true);
    this.searchProfileError.set(null);
    this.lastSearchQuery.set(query);

    try {
      const response = await fetch(
        `${environment.apiBaseUrl}/api/v1/estados/usuarios/${encodeURIComponent(query)}`,
        {
          method: 'GET',
          headers: { 'Accept': 'application/json' }
        }
      );

      if (!response.ok) {
        if (response.status === 404) {
          throw new Error(`No se encontró ningún usuario para "${query}".`);
        }
        throw new Error(await this.parseErrorMessage(response, 'No fue posible consultar el perfil del usuario'));
      }

      const payload = await response.json() as
        | UserProfileApiResponse
        | { data?: UserProfileApiResponse; user?: UserProfileApiResponse; usuario?: UserProfileApiResponse };

      const rawProfile = this.extractProfilePayload(payload);
      if (!rawProfile) {
        throw new Error(`No se encontró un perfil válido para "${query}".`);
      }

      const normalized = this.normalizeProfileResponse(rawProfile, fallbackId, query);
      this.searchedProfile.set(normalized);
      return normalized;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Error al buscar el perfil del usuario.';
      this.searchProfileError.set(message);
      this.searchedProfile.set(null);
      return null;
    } finally {
      this.isSearchingProfile.set(false);
    }
  }

  buildSavePayload(overrides: Partial<SaveUserRequest> = {}): SaveUserRequest {
    const current = this.user();
    const mergedName = (overrides.name ?? current.name ?? '').trim();
    const mergedLastName = (overrides.lastName ?? current.lastName ?? '').trim();
    const mergedTokensQuota = Number.isFinite(Number(overrides.tokensQuota ?? current.tokensQuota))
      ? Math.max(0, Math.round(Number(overrides.tokensQuota ?? current.tokensQuota)))
      : 0;
    const mergedQuotaPercent = overrides.quotaPercent !== undefined
      ? Math.min(100, Math.max(0, Math.round(Number(overrides.quotaPercent))))
      : this.computeQuotaPercent(current.tokensUsed, mergedTokensQuota);
    const mergedPermissions = Array.isArray(overrides.permissions)
      ? overrides.permissions.filter((p) => typeof p === 'string' && p.trim().length > 0)
      : current.permissions.length > 0
        ? [...current.permissions]
        : ['infra:read'];

    return {
      id: Number.isInteger(Number(overrides.id ?? current.id)) ? Number(overrides.id ?? current.id) : 0,
      name: mergedName,
      lastName: mergedLastName,
      dni: (overrides.dni ?? current.dni ?? '').trim(),
      role: (overrides.role ?? current.role ?? '').trim(),
      email: (overrides.email ?? current.email ?? '').trim(),
      department: (overrides.department ?? current.department ?? '').trim(),
      avatarInitials: (overrides.avatarInitials ?? '').trim()
        ? (overrides.avatarInitials ?? '').trim().toUpperCase()
        : this.computeInitials(mergedName, mergedLastName),
      avatarUrl: (overrides.avatarUrl ?? current.avatarUrl ?? '').trim(),
      status: (overrides.status ?? current.status ?? 'active').trim() || 'active',
      tokensQuota: mergedTokensQuota,
      quotaPercent: mergedQuotaPercent,
      permissions: mergedPermissions,
      preferences: {
        ...current.preferences,
        ...(overrides.preferences || {})
      }
    };
  }

  async saveUser(overrides: Partial<SaveUserRequest> = {}): Promise<SaveUserResult> {
    this.isSaving.set(true);
    this.saveError.set(null);
    this.saveSuccessMessage.set(null);

    const payload = this.buildSavePayload(overrides);

    try {
      const response = await fetch(`${environment.apiBaseUrl}/api/v1/usuario`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json'
        },
        body: JSON.stringify(payload)
      });

      if (!response.ok) {
        const errorMessage = await this.parseErrorMessage(response);
        this.saveError.set(errorMessage);
        return {
          success: false,
          user: this.user(),
          error: errorMessage
        };
      }

      const responseData = await this.parseSuccessPayload(response);
      const savedUser = this.applySavedResponse(payload, responseData.userPatch);
      const successMessage = responseData.message || 'Datos de usuario guardados correctamente.';

      this.saveSuccessMessage.set(successMessage);
      if (this.usersList().length > 0) {
        void this.loadUsersList();
      }
      return {
        success: true,
        user: savedUser,
        message: successMessage
      };
    } catch (error) {
      const errorMessage = error instanceof Error
        ? error.message
        : 'No fue posible guardar los datos del usuario.';
      this.saveError.set(errorMessage);
      return {
        success: false,
        user: this.user(),
        error: errorMessage
      };
    } finally {
      this.isSaving.set(false);
    }
  }

  private applySavedResponse(sent: SaveUserRequest, patch?: Partial<AppUser>): AppUser {
    const current = this.user();
    const merged: AppUser = {
      ...current,
      ...sent,
      ...(patch || {}),
      id: patch?.id !== undefined && Number.isFinite(Number(patch.id))
        ? Number(patch.id)
        : sent.id,
      permissions: Array.isArray(patch?.permissions)
        ? patch.permissions
        : sent.permissions,
      preferences: {
        ...sent.preferences,
        ...(patch?.preferences && typeof patch.preferences === 'object' ? patch.preferences : {})
      },
      tokensUsed: patch?.tokensUsed !== undefined && Number.isFinite(Number(patch.tokensUsed))
        ? Number(patch.tokensUsed)
        : current.tokensUsed
    };
    merged.avatarInitials = merged.avatarInitials?.trim()
      ? merged.avatarInitials.trim().toUpperCase()
      : this.computeInitials(merged.name, merged.lastName);
    merged.quotaPercent = this.computeQuotaPercent(merged.tokensUsed, merged.tokensQuota, patch?.quotaPercent);

    this.user.set(merged);
    this.persistLocalUser(merged);
    return merged;
  }

  private async parseSuccessPayload(response: Response): Promise<{ userPatch?: Partial<AppUser>; message?: string }> {
    const rawText = await response.text();
    if (!rawText.trim()) {
      return {};
    }

    try {
      const parsed = JSON.parse(rawText) as unknown;
      if (typeof parsed === 'string') {
        return { message: parsed };
      }
      if (parsed && typeof parsed === 'object') {
        const record = parsed as Record<string, unknown>;
        const message = typeof record['message'] === 'string' ? record['message'] : undefined;
        const candidate =
          (record['data'] && typeof record['data'] === 'object' ? record['data'] : null) ??
          (record['user'] && typeof record['user'] === 'object' ? record['user'] : null) ??
          (record['usuario'] && typeof record['usuario'] === 'object' ? record['usuario'] : null) ??
          record;

        if (candidate && typeof candidate === 'object') {
          const obj = candidate as Record<string, unknown>;
          const hasUserField =
            'id' in obj || 'name' in obj || 'email' in obj || 'dni' in obj || 'tokensQuota' in obj;
          return {
            userPatch: hasUserField ? (obj as Partial<AppUser>) : undefined,
            message
          };
        }
        return { message };
      }
    } catch {
      return { message: rawText.trim() };
    }

    return {};
  }

  private async parseErrorMessage(response: Response, fallbackPrefix = 'No fue posible guardar el usuario'): Promise<string> {
    if (response.status === 422) {
      try {
        const validation = await response.json() as SaveUserValidationError;
        const details = validation.detail?.map((item) => {
          const field = item.loc?.length ? item.loc.join('.') : 'Campo';
          return `${field}: ${item.msg}`;
        }).join(' | ');
        return details ? `Error 422 — ${details}` : 'Error 422 — Los datos del usuario no son válidos.';
      } catch {
        return 'Error 422 — Los datos del usuario no son válidos.';
      }
    }

    try {
      const errorPayload = await response.json() as { detail?: unknown; error?: { message?: string }; message?: string };
      if (typeof errorPayload.detail === 'string') return errorPayload.detail;
      if (errorPayload.error?.message) return errorPayload.error.message;
      if (errorPayload.message) return errorPayload.message;
    } catch {
      // Fall through to generic status error.
    }

    return `${fallbackPrefix} (${response.status}).`;
  }

  private extractProfilePayload(
    payload: UserProfileApiResponse | { data?: UserProfileApiResponse; user?: UserProfileApiResponse; usuario?: UserProfileApiResponse }
  ): UserProfileApiResponse | null {
    if (!payload || typeof payload !== 'object') return null;
    if ('data' in payload && payload.data && typeof payload.data === 'object') return payload.data;
    if ('user' in payload && payload.user && typeof payload.user === 'object') return payload.user;
    if ('usuario' in payload && payload.usuario && typeof payload.usuario === 'object') return payload.usuario;
    if ('name' in payload || 'email' in payload) return payload as UserProfileApiResponse;
    return null;
  }

  private normalizeProfileResponse(raw: UserProfileApiResponse, fallbackId?: number, searchQuery = ''): AppUser {
    const matchedFromList = this.usersList().find(
      (item) =>
        (fallbackId !== undefined && item.id === fallbackId) ||
        (raw.email && item.email.toLowerCase() === raw.email.toLowerCase()) ||
        (raw.name && item.name.toLowerCase() === raw.name.toLowerCase())
    );

    const resolvedId =
      raw.id !== undefined && Number.isFinite(Number(raw.id))
        ? Number(raw.id)
        : fallbackId ?? matchedFromList?.id ?? 0;

    let firstName = (raw.name || '').trim();
    let lastName = (raw.lastName || '').trim();
    if (!lastName && firstName.includes(' ')) {
      const parts = firstName.split(/\s+/);
      firstName = parts[0];
      lastName = parts.slice(1).join(' ');
    }

    const tokensQuota = Number.isFinite(Number(raw.tokensQuota)) ? Number(raw.tokensQuota) : 100000;
    const quotaPercent = Number.isFinite(Number(raw.quotaPercent))
      ? Math.min(100, Math.max(0, Math.round(Number(raw.quotaPercent))))
      : 0;
    const tokensUsed = raw.tokensUsed !== undefined && Number.isFinite(Number(raw.tokensUsed))
      ? Number(raw.tokensUsed)
      : Math.round((tokensQuota * quotaPercent) / 100);

    const parsedPermissions = this.parsePermissions(raw.permissions);
    const parsedPreferences = this.parsePreferences(raw.preferences);
    const inferredDni = raw.dni?.trim() || (/^\d{5,}$/.test(searchQuery) ? searchQuery : '');

    return {
      id: resolvedId,
      name: firstName,
      lastName,
      dni: inferredDni,
      role: raw.role || matchedFromList?.role || '',
      email: raw.email || matchedFromList?.email || '',
      department: raw.department || matchedFromList?.department || '',
      avatarInitials: raw.avatarInitials?.trim()
        ? raw.avatarInitials.trim().toUpperCase()
        : this.computeInitials(firstName, lastName),
      avatarUrl: raw.avatarUrl || '',
      status: raw.status || matchedFromList?.status || 'active',
      tokensUsed,
      tokensQuota,
      quotaPercent,
      permissions: parsedPermissions,
      preferences: parsedPreferences
    };
  }

  private parsePermissions(raw?: string[] | string): string[] {
    if (Array.isArray(raw)) {
      return raw.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
    }
    if (typeof raw === 'string' && raw.trim()) {
      try {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          return parsed.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
        }
      } catch {
        return raw.split(',').map((s) => s.trim()).filter(Boolean);
      }
    }
    return [];
  }

  private parsePreferences(raw?: UserPreferences | string): UserPreferences {
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      return { ...DEFAULT_USER.preferences, ...raw };
    }
    if (typeof raw === 'string' && raw.trim()) {
      try {
        const parsed = JSON.parse(raw) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return { ...DEFAULT_USER.preferences, ...(parsed as UserPreferences) };
        }
      } catch {
        // Fall through to defaults.
      }
    }
    return { ...DEFAULT_USER.preferences };
  }

  private computeInitials(name: string, lastName: string): string {
    const first = (name || '').trim().charAt(0);
    const second = (lastName || '').trim().charAt(0) || (name || '').trim().split(/\s+/)[1]?.charAt(0) || '';
    return `${first}${second}`.toUpperCase() || 'DU';
  }

  private computeQuotaPercent(tokensUsed: number, tokensQuota: number, explicitPercent?: number): number {
    if (tokensQuota > 0) {
      return Math.min(100, Math.max(0, Math.round((tokensUsed / tokensQuota) * 100)));
    }
    if (explicitPercent !== undefined && Number.isFinite(explicitPercent)) {
      return Math.min(100, Math.max(0, Math.round(explicitPercent)));
    }
    return 0;
  }

  private loadInitialUser(): AppUser {
    if (typeof localStorage === 'undefined') {
      return { ...DEFAULT_USER };
    }

    try {
      const raw = localStorage.getItem(USER_STORAGE_KEY);
      if (!raw) return { ...DEFAULT_USER };
      const parsed = JSON.parse(raw) as Partial<AppUser>;
      return {
        ...DEFAULT_USER,
        ...parsed,
        permissions: Array.isArray(parsed.permissions) ? parsed.permissions : [...DEFAULT_USER.permissions],
        preferences: {
          ...DEFAULT_USER.preferences,
          ...(parsed.preferences || {})
        }
      };
    } catch {
      return { ...DEFAULT_USER };
    }
  }

  private persistLocalUser(user: AppUser): void {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
    } catch {
      // Ignore storage quota/privacy errors.
    }
  }
}
