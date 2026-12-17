export type DateGroup = 'Hoy' | 'Ayer' | 'Últimos 7 días' | 'Mes anterior';

export interface ChatConversation {
  id: string;
  title: string;
  updatedAt: string;
  dateGroup: DateGroup;
  pinned?: boolean;
  archived?: boolean;
  messageCount?: number;
  category?: 'Legal' | 'Operaciones' | 'Ciberseguridad' | 'Finanzas' | 'General' | 'Observabilidad' | 'Infraestructura' | 'Bases de Datos';
  modelUsed?: string;
  citedSourcesCount?: number;
  tokensUsed?: number;
  positiveFeedbackCount?: number;
}

export interface UserProfile {
  id?: number;
  name: string;
  lastName?: string;
  dni?: string;
  role: string;
  email: string;
  department?: string;
  avatarInitials?: string;
  avatarUrl?: string;
  status: 'online' | 'busy' | 'offline';
  backendStatus?: string;
  tokensUsed: number;
  tokenLimit: number;
  quotaPercent?: number;
  permissions?: string[];
}
