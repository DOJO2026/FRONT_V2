import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { ChatStateService } from '../../../core/services/chat-state.service';
import { SettingsService } from '../../../core/services/settings.service';
import {
  ChatMessage,
  ChatMessageApiResponse,
  ChatMessageSourceApiResponse,
  ChatMessagesRequest,
  ChatValidationError,
  MessageSource,
  ScannedAttachment
} from '../models/chat-message.model';
import { environment } from '../../../../environments/environment';

@Injectable({
  providedIn: 'root'
})
export class ChatService {
  private readonly chatState = inject(ChatStateService);
  private readonly settingsService = inject(SettingsService);

  // Map of conversationId -> ChatMessage[]
  private readonly conversationStore = signal<Record<string, ChatMessage[]>>({});

  // Active generation states
  readonly isThinking = signal<boolean>(false);
  readonly thinkingStep = signal<string>('');
  readonly isStreaming = signal<boolean>(false);
  readonly streamingTokensPerSec = signal<number>(45);

  // Combined flag for active generation
  readonly isGenerating = computed(() => this.isThinking() || this.isStreaming());

  // Contextual attached documents for prompt
  readonly attachedDocs = signal<string[]>([]);

  // Timers & active state tracking
  private thinkingTimeouts: ReturnType<typeof setTimeout>[] = [];
  private streamingInterval: ReturnType<typeof setInterval> | null = null;
  private activeStreamingMessageId: string | null = null;
  private activePendingSources: MessageSource[] = [];

  // Current conversation messages computed from activeChatId
  readonly activeMessages = computed(() => {
    const activeId = this.chatState.activeChatId();
    return this.conversationStore()[activeId] || [];
  });

  // Loading and error state for messages
  readonly isLoadingMessages = signal(false);
  readonly messagesError = signal<string | null>(null);
  private readonly skipNextLoadConversationIds = new Set<string>();

  constructor() {
    effect(() => {
      const conversationId = this.chatState.activeChatId();
      if (!conversationId) return;

      if (this.skipNextLoadConversationIds.has(conversationId)) {
        this.skipNextLoadConversationIds.delete(conversationId);
        return;
      }

      if (this.chatState.isPersistedConversationId(conversationId)) {
        void this.loadConversationMessages(conversationId);
      }
    });
  }

  startClaimFlow(): void {
    if (!this.chatState.activeChatId()) {
      this.chatState.newChat();
    }
    const activeId = this.chatState.activeChatId();
    this.chatState.renameChat(activeId, 'Diagnóstico de Incidencia #INC-8942');
    this.sendMessage('Reportar una incidencia técnica en producción');
  }

  sendMessage(content: string): void {
    if (!content.trim() || this.isGenerating()) return;

    if (!this.chatState.activeChatId()) {
      this.chatState.newChat();
    }
    const activeId = this.chatState.activeChatId();
    const currentMessages = this.conversationStore()[activeId] || [];
    const lastAssistantMsg = [...currentMessages].reverse().find((m) => m.role === 'assistant');

    const userMsgId = `usr-${Date.now()}`;
    const userMessage: ChatMessage = {
      id: userMsgId,
      conversationId: activeId,
      role: 'user',
      content: content.trim(),
      timestamp: this.getCurrentTimeString(),
      status: 'complete'
    };

    // Append user message immediately
    this.appendMessage(activeId, userMessage);

    // Detect and preserve existing claim workflow behavior locally.
    const isClaimContext =
      lastAssistantMsg?.interactiveType === 'claim_prompt_request' ||
      content.toLowerCase().includes('incidencia') ||
      content.toLowerCase().includes('caída') ||
      content.toLowerCase().includes('error') ||
      content.toLowerCase().includes('latencia') ||
      content.toLowerCase().includes('spanner') ||
      content.toLowerCase().includes('gateway') ||
      content.toLowerCase().includes('cluster') ||
      content.toLowerCase().includes('fallo') ||
      content.toLowerCase().includes('bug');

    // The backend owns claim decisions and interactive response metadata.
    // Keep the local naming behavior, but remove mock response generation.
    const currentChat = this.chatState.conversations().find((c) => c.id === activeId);
    if (currentChat && currentChat.title === 'Nueva conversación') {
      const summaryTitle = content.length > 40 ? content.slice(0, 40) + '...' : content;
      this.chatState.renameChat(activeId, summaryTitle);
    }

    void this.postMessage(activeId, content.trim(), isClaimContext);
  }

  private async postMessage(conversationId: string, content: string, _isClaimContext: boolean): Promise<void> {
    const requestAttachedDocs = [...this.attachedDocs()];
    const backendConversationId = this.chatState.toBackendConversationId(conversationId);
    const request: ChatMessagesRequest = {
      ...(backendConversationId !== undefined ? { conversationId: backendConversationId } : {}),
      content,
      temperature: this.settingsService.temperature(),
      reasoningDepth: this.settingsService.reasoningDepth(),
      stream: this.settingsService.streamOutput(),
      attachedDocs: requestAttachedDocs
    };
    this.attachedDocs.set([]);

    this.isThinking.set(true);
    this.thinkingStep.set('Enviando consulta al agente...');

    try {
      const response = await fetch(`${environment.apiBaseUrl}/api/v1/chat/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': request.stream ? 'text/event-stream, application/json' : 'application/json'
        },
        body: JSON.stringify(request)
      });

      if (!response.ok) {
        await this.handleApiError(response, conversationId);
        return;
      }

      const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
      if (contentType.includes('text/event-stream')) {
        await this.consumeStreamingResponse(conversationId, response);
      } else {
        const payload = await response.json() as
          | ChatMessageApiResponse
          | { success?: boolean; data?: ChatMessageApiResponse | { message?: ChatMessageApiResponse } };
        const message = this.extractSingleMessage(payload);
        this.isThinking.set(false);
        this.thinkingStep.set('');
        if (message) {
          this.appendApiMessage(conversationId, message);
        } else {
          this.appendApiError(conversationId, 'La respuesta del agente no tiene un formato válido.');
        }
      }
    } catch (error) {
      this.appendApiError(conversationId, error instanceof Error ? error.message : 'No fue posible conectar con el agente.');
    } finally {
      if (!this.isStreaming()) {
        this.isThinking.set(false);
        this.thinkingStep.set('');
      }
    }
  }

  private extractSingleMessage(
    payload: ChatMessageApiResponse | { success?: boolean; data?: ChatMessageApiResponse | { message?: ChatMessageApiResponse } }
  ): ChatMessageApiResponse | null {
    if (!payload || typeof payload !== 'object') return null;
    if ('data' in payload && payload.data && typeof payload.data === 'object') {
      if ('message' in payload.data && payload.data.message) {
        return payload.data.message;
      }
      if ('content' in payload.data) {
        return payload.data as ChatMessageApiResponse;
      }
    }
    if ('content' in payload) {
      return payload as ChatMessageApiResponse;
    }
    return null;
  }

  private async handleApiError(response: Response, conversationId: string): Promise<void> {
    this.isThinking.set(false);
    this.thinkingStep.set('');

    if (response.status === 422) {
      try {
        const validation = await response.json() as ChatValidationError;
        const details = validation.detail?.map((item) => {
          const field = item.loc?.length ? item.loc.join('.') : 'Solicitud';
          return `${field}: ${item.msg}`;
        }).join('\n') || 'Los datos enviados no son válidos.';
        this.appendApiError(conversationId, `Error 422 — Datos inválidos\n${details}`);
        return;
      } catch {
        // Fall through to generic handling.
      }
    }

    let message = `El agente respondió con un error (${response.status}).`;
    try {
      const errorPayload = await response.json() as { detail?: unknown; error?: { message?: string }; message?: string };
      if (typeof errorPayload.detail === 'string') message = errorPayload.detail;
      if (errorPayload.error?.message) message = errorPayload.error.message;
      if (errorPayload.message) message = errorPayload.message;
    } catch {
      // Preserve the generic status message.
    }
    this.appendApiError(conversationId, message);
  }

  private appendApiError(conversationId: string, message: string): void {
    this.appendMessage(conversationId, {
      id: `ai-error-${Date.now()}`,
      conversationId,
      role: 'assistant',
      content: `⚠️ ${message}`,
      timestamp: this.getCurrentTimeString(),
      status: 'error'
    });
  }

  acceptClaimAttachment(messageId: string): void {
    const activeId = this.chatState.activeChatId();
    this.conversationStore.update((store) => {
      const list = store[activeId] || [];
      return {
        ...store,
        [activeId]: list.map((m) =>
          m.id === messageId
            ? {
                ...m,
                interactiveType: 'claim_uploader',
                attachmentState: {
                  isScanning: false,
                  isProcessed: false
                }
              }
            : m
        )
      };
    });
  }

  declineClaimAttachment(messageId: string): void {
    const activeId = this.chatState.activeChatId();
    this.conversationStore.update((store) => {
      const list = store[activeId] || [];
      return {
        ...store,
        [activeId]: list.map((m) =>
          m.id === messageId
            ? {
                ...m,
                interactiveType: undefined
              }
            : m
        )
      };
    });

    const confirmMsg: ChatMessage = {
      id: `ai-${Date.now()}`,
      conversationId: activeId,
      role: 'assistant',
      content: `Comprendido. Hemos radicado formalmente tu reclamo bajo el expediente **#REC-2026-8942-ALL** sin documentación adjunta.\n\nEl perito asignado evaluará tu declaración preliminar y, de ser necesario para la liquidación de la indemnización, se comunicará contigo al correo registrado en tu perfil corporativo. Puedes consultar el estado en cualquier momento.`,
      timestamp: this.getCurrentTimeString(),
      modelUsed: 'Gemini 1.5 Pro • RAG',
      status: 'complete'
    };
    this.appendMessage(activeId, confirmMsg);
  }

  finalizeScannedDocument(messageId: string, file: ScannedAttachment): void {
    const activeId = this.chatState.activeChatId();

    this.conversationStore.update((store) => {
      const list = store[activeId] || [];
      return {
        ...store,
        [activeId]: list.map((m) =>
          m.id === messageId
            ? {
                ...m,
                content: `Documento adjunto preparado: **${file.name}**`,
                interactiveType: 'claim_scanned_result',
                attachmentState: {
                  file,
                  isScanning: false,
                  isProcessed: true
                }
              }
            : m
        )
      };
    });

    this.attachedDocs.set([file.name]);
  }

  startNewCleanChat(): void {
    this.chatState.newChat();
  }

  private startThinkingSequence(_conversationId: string, _prompt: string): void {
    this.isThinking.set(true);
    this.thinkingStep.set('Enviando consulta al agente...');
  }

  private startStreamingResponse(_conversationId: string, _prompt: string): void {
    // Streaming is handled by consumeStreamingResponse() using the Azure backend SSE.
  }

  stopGeneration(): void {
    if (!this.isGenerating()) return;

    this.clearAllTimers();

    const activeId = this.chatState.activeChatId();
    const msgId = this.activeStreamingMessageId;

    if (msgId) {
      const messages = this.conversationStore()[activeId] || [];
      const current = messages.find((m) => m.id === msgId);
      if (current) {
        const haltedContent = current.content
          ? `${current.content}\n\n*(Generación detenida por el usuario)*`
          : '*(Generación detenida por el usuario)*';
        this.finalizeStreaming(activeId, msgId, haltedContent, this.activePendingSources);
      }
    }

    this.isThinking.set(false);
    this.isStreaming.set(false);
    this.thinkingStep.set('');
    this.activeStreamingMessageId = null;
  }

  private finalizeStreaming(
    conversationId: string,
    messageId: string,
    finalContent: string,
    sources: MessageSource[],
    metadata: Partial<ChatMessage> = {}
  ): void {
    this.clearAllTimers();
    this.isStreaming.set(false);
    this.activeStreamingMessageId = null;

    this.conversationStore.update((store) => {
      const list = store[conversationId] || [];
      return {
        ...store,
        [conversationId]: list.map((m) =>
          m.id === messageId
            ? {
                ...m,
                ...metadata,
                content: finalContent,
                status: metadata.status === 'error' ? 'error' : 'complete',
                sources
              }
            : m
        )
      };
    });
  }

  private updateMessageContent(
    conversationId: string,
    messageId: string,
    content: string,
    status: 'streaming' | 'complete'
  ): void {
    this.conversationStore.update((store) => {
      const list = store[conversationId] || [];
      return {
        ...store,
        [conversationId]: list.map((m) =>
          m.id === messageId ? { ...m, content, status } : m
        )
      };
    });
  }

  private clearAllTimers(): void {
    this.thinkingTimeouts.forEach((t) => clearTimeout(t));
    this.thinkingTimeouts = [];
    if (this.streamingInterval) {
      clearInterval(this.streamingInterval);
      this.streamingInterval = null;
    }
  }

  private appendMessage(conversationId: string, msg: ChatMessage): void {
    this.conversationStore.update((store) => {
      const currentList = store[conversationId] || [];
      return {
        ...store,
        [conversationId]: [...currentList, msg]
      };
    });
  }

  provideFeedback(messageId: string, type: 'up' | 'down'): void {
    const activeId = this.chatState.activeChatId();
    this.conversationStore.update((store) => {
      const list = store[activeId] || [];
      return {
        ...store,
        [activeId]: list.map((m) =>
          m.id === messageId ? { ...m, feedback: m.feedback === type ? null : type } : m
        )
      };
    });
  }

  regenerate(messageId: string): void {
    this.stopGeneration();

    const activeId = this.chatState.activeChatId();
    const messages = this.conversationStore()[activeId] || [];
    const index = messages.findIndex((m) => m.id === messageId);
    if (index > 0 && messages[index - 1].role === 'user') {
      const prompt = messages[index - 1].content;
      // Remove old assistant message and trigger re-generation
      this.conversationStore.update((store) => ({
        ...store,
        [activeId]: messages.slice(0, index)
      }));

      this.isThinking.set(true);
      this.thinkingStep.set('Regenerando respuesta con nuevas ponderaciones RAG...');
      void this.postMessage(activeId, prompt, false);
    }
  }

  addAttachedDoc(name: string): void {
    if (!name.trim() || this.attachedDocs().includes(name.trim())) return;
    this.attachedDocs.update((docs) => [...docs, name.trim()]);
  }

  removeAttachedDoc(name: string): void {
    this.attachedDocs.update((docs) => docs.filter((d) => d !== name));
  }

  private getCurrentTimeString(): string {
    const now = new Date();
    return now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  private async consumeStreamingResponse(conversationId: string, response: Response): Promise<void> {
    if (!response.body) {
      this.appendApiError(conversationId, 'La respuesta streaming no contiene datos.');
      return;
    }

    const aiMsgId = `ai-${Date.now()}`;
    let currentConversationId = conversationId;
    let accumulatedContent = '';
    let sources: MessageSource[] = [];
    const finalMetadata: Partial<ChatMessage> = {};

    this.isThinking.set(false);
    this.thinkingStep.set('');
    this.isStreaming.set(true);
    this.activeStreamingMessageId = aiMsgId;

    this.appendMessage(currentConversationId, {
      id: aiMsgId,
      conversationId: currentConversationId,
      role: 'assistant',
      content: '',
      timestamp: this.getCurrentTimeString(),
      modelUsed: this.settingsService.currentModelDetails().name,
      status: 'streaming',
      sources: []
    });

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let eventName = 'message';
    let dataLines: string[] = [];

    const flushEvent = () => {
      if (!dataLines.length) return;
      const rawData = dataLines.join('\n');
      dataLines = [];
      const currentEvent = eventName;
      eventName = 'message';

      this.processStreamEvent(
        currentConversationId,
        aiMsgId,
        currentEvent,
        rawData,
        (delta) => { accumulatedContent += delta; },
        (nextSources) => { sources = nextSources; },
        (meta, backendConvId) => {
          Object.assign(finalMetadata, meta);
          if (backendConvId !== undefined) {
            currentConversationId = this.reconcileConversationId(currentConversationId, backendConvId);
          }
        }
      );
    };

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const line = rawLine.replace(/\r$/, '');
        if (line.startsWith('event:')) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trim());
        } else if (line === '') {
          flushEvent();
        }
      }
    }

    if (buffer.trim()) {
      const trailing = buffer.replace(/\r$/, '');
      if (trailing.startsWith('data:')) {
        dataLines.push(trailing.slice(5).trim());
      }
    }
    flushEvent();

    this.finalizeStreaming(currentConversationId, aiMsgId, accumulatedContent, sources, finalMetadata);
  }

  private processStreamEvent(
    conversationId: string,
    aiMsgId: string,
    eventName: string,
    rawData: string,
    appendDelta: (delta: string) => void,
    setSources: (sources: MessageSource[]) => void,
    applyMetadata: (metadata: Partial<ChatMessage>, backendConversationId?: number | string) => void
  ): void {
    try {
      const data = JSON.parse(rawData) as unknown;

      if (eventName === 'thinking') {
        const payload = data as { step?: string };
        if (payload.step) {
          this.thinkingStep.set(payload.step);
          this.isThinking.set(true);
          this.isStreaming.set(false);
        }
      } else if (eventName === 'sources') {
        const payload = Array.isArray(data) ? data as ChatMessageSourceApiResponse[] : [];
        const mapped = this.mapApiSources(payload);
        setSources(mapped);
        this.updateMessageSources(conversationId, aiMsgId, mapped);
      } else if (eventName === 'token') {
        const payload = data as { delta?: string };
        if (payload.delta) {
          this.isThinking.set(false);
          this.isStreaming.set(true);
          appendDelta(payload.delta);
          const messages = this.conversationStore()[conversationId] || [];
          const current = messages.find((m) => m.id === aiMsgId)?.content || '';
          this.updateMessageContent(conversationId, aiMsgId, current + payload.delta, 'streaming');
        }
      } else if (eventName === 'done' || eventName === 'message') {
        const payload = data as Partial<ChatMessageApiResponse> & { delta?: string };
        if (payload.delta) {
          this.isThinking.set(false);
          this.isStreaming.set(true);
          appendDelta(payload.delta);
          const messages = this.conversationStore()[conversationId] || [];
          const current = messages.find((m) => m.id === aiMsgId)?.content || '';
          this.updateMessageContent(conversationId, aiMsgId, current + payload.delta, 'streaming');
        }
        if (payload.content && eventName === 'done') {
          const messages = this.conversationStore()[conversationId] || [];
          const current = messages.find((m) => m.id === aiMsgId)?.content || '';
          if (!current) {
            appendDelta(payload.content);
            this.updateMessageContent(conversationId, aiMsgId, payload.content, 'streaming');
          }
        }
        if (Array.isArray(payload.sources) && payload.sources.length > 0) {
          const mapped = this.mapApiSources(payload.sources);
          setSources(mapped);
          this.updateMessageSources(conversationId, aiMsgId, mapped);
        }
        const metadata: Partial<ChatMessage> = {};
        if (payload.modelUsed) metadata.modelUsed = payload.modelUsed;
        if (payload.interactiveType) metadata.interactiveType = payload.interactiveType;
        if (payload.claimDetails) metadata.claimDetails = payload.claimDetails;
        if (payload.feedback !== undefined) metadata.feedback = payload.feedback;
        if (payload.status) metadata.status = payload.status;
        if (payload.timestamp) metadata.timestamp = payload.timestamp;
        if (payload.blocked !== undefined) metadata.blocked = payload.blocked;
        if (Array.isArray(payload.toolsUsed)) metadata.toolsUsed = payload.toolsUsed;

        applyMetadata(metadata, payload.conversationId);

        if (eventName === 'done') {
          this.isStreaming.set(false);
        }
      }
    } catch {
      // Ignore malformed SSE events and continue consuming the stream.
    }
  }

  private appendApiMessage(conversationId: string, message: ChatMessageApiResponse): void {
    const targetConversationId = this.reconcileConversationId(conversationId, message.conversationId);

    this.appendMessage(targetConversationId, {
      id: message.id !== undefined && message.id !== null ? String(message.id) : `ai-${Date.now()}`,
      conversationId: targetConversationId,
      role: 'assistant',
      content: message.content || '',
      timestamp: message.timestamp || this.getCurrentTimeString(),
      sources: this.mapApiSources(message.sources),
      status: message.status === 'error' ? 'error' : 'complete',
      feedback: message.feedback,
      modelUsed: message.modelUsed,
      interactiveType: message.interactiveType,
      claimDetails: message.claimDetails,
      blocked: message.blocked ?? false,
      toolsUsed: Array.isArray(message.toolsUsed) ? message.toolsUsed : undefined
    });
  }

  private reconcileConversationId(localConversationId: string, backendConversationId?: number | string): string {
    if (backendConversationId === undefined || backendConversationId === null) {
      return localConversationId;
    }

    const numericId = Number(backendConversationId);
    if (!Number.isInteger(numericId) || numericId <= 0) {
      return localConversationId;
    }

    const resolvedId = String(numericId);
    if (resolvedId === localConversationId) {
      return localConversationId;
    }

    this.skipNextLoadConversationIds.add(resolvedId);

    this.conversationStore.update((store) => {
      const localMessages = (store[localConversationId] || []).map((msg) => ({
        ...msg,
        conversationId: resolvedId
      }));
      const existingMessages = store[resolvedId] || [];
      const nextStore = { ...store };
      delete nextStore[localConversationId];
      nextStore[resolvedId] = existingMessages.length ? [...existingMessages, ...localMessages] : localMessages;
      return nextStore;
    });

    return this.chatState.syncConversationId(localConversationId, numericId);
  }

  private mapApiSources(sources?: ChatMessageSourceApiResponse[]): MessageSource[] {
    if (!Array.isArray(sources)) return [];
    return sources.map((source, index) => ({
      id: source.id || `src-api-${index}-${Date.now()}`,
      title: source.title || 'Fuente documental',
      url: source.url,
      page: source.page,
      snippet: source.snippet || '',
      confidence: source.confidence ?? 0,
      category: source.category
    }));
  }

  private updateMessageSources(conversationId: string, messageId: string, sources: MessageSource[]): void {
    this.conversationStore.update((store) => {
      const list = store[conversationId] || [];
      return {
        ...store,
        [conversationId]: list.map((message) =>
          message.id === messageId ? { ...message, sources } : message
        )
      };
    });
  }

  async loadConversationMessages(conversationId: string): Promise<void> {
    if (!this.chatState.isPersistedConversationId(conversationId)) {
      return;
    }

    this.isLoadingMessages.set(true);
    this.messagesError.set(null);

    try {
      const response = await fetch(
        `${environment.apiBaseUrl}/api/v1/chat/conversations/${encodeURIComponent(conversationId)}/messages`,
        {
          method: 'GET',
          headers: { 'Accept': 'application/json' }
        }
      );

      if (!response.ok) {
        if (response.status === 422) {
          const validation = await response.json() as ChatValidationError;
          const details = validation.detail?.map((item) =>
            `${item.loc?.join('.') || 'id'}: ${item.msg}`
          ).join('\n') || 'El identificador de conversación no es válido.';
          throw new Error(`Error 422 — ${details}`);
        }
        throw new Error(`No fue posible cargar los mensajes (${response.status}).`);
      }

      const payload = await response.json() as
        | ChatMessageApiResponse[]
        | { data?: ChatMessageApiResponse[] | { messages?: ChatMessageApiResponse[] }; messages?: ChatMessageApiResponse[]; items?: ChatMessageApiResponse[] };

      let messages: ChatMessageApiResponse[] = [];
      if (Array.isArray(payload)) {
        messages = payload;
      } else if (Array.isArray(payload?.data)) {
        messages = payload.data;
      } else if (payload?.data && typeof payload.data === 'object' && Array.isArray(payload.data.messages)) {
        messages = payload.data.messages;
      } else if (Array.isArray(payload?.messages)) {
        messages = payload.messages;
      } else if (Array.isArray(payload?.items)) {
        messages = payload.items;
      }

      this.conversationStore.update((store) => ({
        ...store,
        [conversationId]: messages.map((message) => this.normalizeApiMessage(conversationId, message))
      }));
    } catch (error) {
      this.messagesError.set(error instanceof Error ? error.message : 'Error al cargar los mensajes.');
    } finally {
      this.isLoadingMessages.set(false);
    }
  }

  private normalizeApiMessage(conversationId: string, message: ChatMessageApiResponse): ChatMessage {
    return {
      id: message.id !== undefined && message.id !== null ? String(message.id) : `msg-${Date.now()}-${Math.random()}`,
      conversationId: message.conversationId !== undefined && message.conversationId !== null
        ? String(message.conversationId)
        : conversationId,
      role: message.role === 'assistant' ? 'assistant' : 'user',
      content: message.content || '',
      timestamp: message.timestamp || this.getCurrentTimeString(),
      status: message.status || 'complete',
      feedback: message.feedback,
      modelUsed: message.modelUsed,
      interactiveType: message.interactiveType,
      claimDetails: message.claimDetails,
      blocked: message.blocked ?? false,
      toolsUsed: Array.isArray(message.toolsUsed) ? message.toolsUsed : undefined,
      sources: this.mapApiSources(message.sources)
    };
  }
}
