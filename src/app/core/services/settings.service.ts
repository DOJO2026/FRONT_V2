import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { SaveUserRequest, SaveUserResult, UserPreferences } from '../models/user.model';
import { UserService } from './user.service';

export interface ModelOption {
  id: string;
  name: string;
  tagline: string;
  contextWindow: string;
  badge: string;
  badgeColor: string;
  isRecommended?: boolean;
}

export const AVAILABLE_MODELS: ModelOption[] = [
  {
    id: 'gemini-1.5-pro',
    name: 'Gemini 1.5 Pro',
    tagline: 'Razonamiento complejo, diagnóstico de infraestructura y correlación de telemetría RAG.',
    contextWindow: '2M tokens',
    badge: 'Producción',
    badgeColor: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20',
    isRecommended: true
  },
  {
    id: 'gemini-1.5-flash',
    name: 'Gemini 1.5 Flash',
    tagline: 'Latencia ultra-baja (<400ms). Ideal para clasificación rápida y extracción de campos.',
    contextWindow: '1M tokens',
    badge: 'Ultra Rápido',
    badgeColor: 'text-cyan-400 bg-cyan-500/10 border-cyan-500/20'
  },
  {
    id: 'gemma-2-27b',
    name: 'Gemma 2 27B (On-Premises)',
    tagline: 'Despliegue soberano en infraestructura privada sin salida a internet público.',
    contextWindow: '128K tokens',
    badge: 'Soberano',
    badgeColor: 'text-amber-400 bg-amber-500/10 border-amber-500/20'
  }
];

@Injectable({
  providedIn: 'root'
})
export class SettingsService {
  private readonly userService = inject(UserService);

  readonly isOpen = signal<boolean>(false);
  readonly activeTab = signal<'model' | 'rag' | 'profile' | 'security'>('model');

  // Model & Inference Signals (initialized from persisted user preferences)
  readonly selectedModel = signal<string>(this.userService.user().preferences.selectedModel || 'gemini-1.5-pro');
  readonly temperature = signal<number>(this.userService.user().preferences.temperature ?? 0.2); // 0.0 - 1.0
  readonly reasoningDepth = signal<'disabled' | 'standard' | 'deep'>(
    this.userService.user().preferences.reasoningDepth || 'standard'
  );
  readonly streamOutput = signal<boolean>(this.userService.user().preferences.streamOutput ?? true);

  // RAG & Vector Search Signals
  readonly embeddingModel = signal<string>(this.userService.user().preferences.embeddingModel || 'text-embedding-004');
  readonly similarityThreshold = signal<number>(this.userService.user().preferences.similarityThreshold ?? 0.82); // 0.50 - 0.95
  readonly topKChunks = signal<number>(this.userService.user().preferences.topKChunks ?? 8); // 3 - 15
  readonly hybridSearch = signal<boolean>(this.userService.user().preferences.hybridSearch ?? true);

  // User Profile & Quotas (sourced from UserService)
  readonly userId = computed(() => this.userService.user().id);
  readonly userFirstName = computed(() => this.userService.user().name);
  readonly userLastName = computed(() => this.userService.user().lastName);
  readonly userName = this.userService.fullName;
  readonly userDni = computed(() => this.userService.user().dni);
  readonly userEmail = computed(() => this.userService.user().email);
  readonly userRole = computed(() => this.userService.user().role);
  readonly userDepartment = computed(() => this.userService.user().department);
  readonly userAvatarInitials = computed(() => this.userService.user().avatarInitials);
  readonly userAvatarUrl = computed(() => this.userService.user().avatarUrl);
  readonly userStatus = computed(() => this.userService.user().status);
  readonly userPermissions = computed(() => this.userService.user().permissions);
  readonly tokensUsed = computed(() => this.userService.user().tokensUsed);
  readonly tokensQuota = computed(() => this.userService.user().tokensQuota);
  readonly quotaRequestPending = signal<boolean>(false);

  // Save state from UserService
  readonly isSavingUser = this.userService.isSaving;
  readonly saveUserError = this.userService.saveError;
  readonly saveUserSuccess = this.userService.saveSuccessMessage;

  // Security & Data Privacy
  readonly allowHistory = signal<boolean>(true);
  readonly zeroDataRetention = signal<boolean>(this.userService.user().preferences.zeroDataRetention ?? true);

  // Computed properties
  readonly currentModelDetails = computed(() => {
    return AVAILABLE_MODELS.find((m) => m.id === this.selectedModel()) || AVAILABLE_MODELS[0];
  });

  readonly quotaPercent = computed(() => {
    const quota = this.tokensQuota();
    if (quota <= 0) return this.userService.user().quotaPercent;
    return Math.min(100, Math.round((this.tokensUsed() / quota) * 100));
  });

  constructor() {
    effect(() => {
      const prefs = this.userService.user().preferences;
      if (!prefs) return;
      if (prefs.selectedModel) this.selectedModel.set(prefs.selectedModel);
      if (prefs.temperature !== undefined) this.temperature.set(prefs.temperature);
      if (prefs.reasoningDepth) this.reasoningDepth.set(prefs.reasoningDepth);
      if (prefs.streamOutput !== undefined) this.streamOutput.set(prefs.streamOutput);
      if (prefs.embeddingModel) this.embeddingModel.set(prefs.embeddingModel);
      if (prefs.similarityThreshold !== undefined) this.similarityThreshold.set(prefs.similarityThreshold);
      if (prefs.topKChunks !== undefined) this.topKChunks.set(prefs.topKChunks);
      if (prefs.hybridSearch !== undefined) this.hybridSearch.set(prefs.hybridSearch);
      if (prefs.zeroDataRetention !== undefined) this.zeroDataRetention.set(prefs.zeroDataRetention);
    });
  }

  open(tab: 'model' | 'rag' | 'profile' | 'security' = 'model'): void {
    this.userService.clearSaveFeedback();
    this.activeTab.set(tab);
    this.isOpen.set(true);
  }

  close(): void {
    this.userService.clearSaveFeedback();
    this.isOpen.set(false);
  }

  toggle(): void {
    this.isOpen.update((v) => !v);
  }

  setActiveTab(tab: 'model' | 'rag' | 'profile' | 'security'): void {
    this.activeTab.set(tab);
  }

  setModel(modelId: string): void {
    this.selectedModel.set(modelId);
  }

  setTemperature(temp: number): void {
    this.temperature.set(parseFloat(temp.toFixed(2)));
  }

  setReasoningDepth(depth: 'disabled' | 'standard' | 'deep'): void {
    this.reasoningDepth.set(depth);
  }

  setSimilarityThreshold(val: number): void {
    this.similarityThreshold.set(parseFloat(val.toFixed(2)));
  }

  setTopK(k: number): void {
    this.topKChunks.set(k);
  }

  toggleHybridSearch(): void {
    this.hybridSearch.update((v) => !v);
  }

  toggleStreamOutput(): void {
    this.streamOutput.update((v) => !v);
  }

  toggleZeroDataRetention(): void {
    this.zeroDataRetention.update((v) => !v);
  }

  updateUserProfileField(partial: Partial<SaveUserRequest>): void {
    this.userService.updateLocalUser(partial);
  }

  getCurrentPreferences(): UserPreferences {
    return {
      theme: 'light',
      streamOutput: this.streamOutput(),
      selectedModel: this.selectedModel(),
      temperature: this.temperature(),
      reasoningDepth: this.reasoningDepth(),
      embeddingModel: this.embeddingModel(),
      similarityThreshold: this.similarityThreshold(),
      topKChunks: this.topKChunks(),
      hybridSearch: this.hybridSearch(),
      zeroDataRetention: this.zeroDataRetention()
    };
  }

  async saveUserAndSettings(overrides: Partial<SaveUserRequest> = {}): Promise<SaveUserResult> {
    return this.userService.saveUser({
      ...overrides,
      quotaPercent: this.quotaPercent(),
      preferences: {
        ...this.getCurrentPreferences(),
        ...(overrides.preferences || {})
      }
    });
  }

  async requestQuotaExpansion(): Promise<void> {
    if (this.quotaRequestPending()) return;
    this.quotaRequestPending.set(true);

    try {
      const nextQuota = this.tokensQuota() + 50000;
      const nextPercent = nextQuota > 0
        ? Math.min(100, Math.round((this.tokensUsed() / nextQuota) * 100))
        : 0;
      await this.saveUserAndSettings({
        tokensQuota: nextQuota,
        quotaPercent: nextPercent
      });
    } finally {
      this.quotaRequestPending.set(false);
    }
  }

  resetDefaults(): void {
    this.selectedModel.set('gemini-1.5-pro');
    this.temperature.set(0.2);
    this.reasoningDepth.set('standard');
    this.streamOutput.set(true);
    this.similarityThreshold.set(0.82);
    this.topKChunks.set(8);
    this.hybridSearch.set(true);
    this.zeroDataRetention.set(true);
  }
}
