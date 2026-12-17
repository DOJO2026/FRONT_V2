import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AppUser, UserListItem } from '../../../../core/models/user.model';
import { SettingsService } from '../../../../core/services/settings.service';
import { UserService } from '../../../../core/services/user.service';
import { AiAvatarComponent } from '../../../../shared/ui/ai-avatar';
import { AiButtonComponent } from '../../../../shared/ui/ai-button';
import { AiChipComponent } from '../../../../shared/ui/ai-chip';
import { AiIconComponent } from '../../../../shared/ui/ai-icon';
import { AiSpinnerComponent } from '../../../../shared/ui/ai-spinner';

@Component({
  selector: 'app-users-directory',
  standalone: true,
  imports: [
    FormsModule,
    AiAvatarComponent,
    AiButtonComponent,
    AiChipComponent,
    AiIconComponent,
    AiSpinnerComponent
  ],
  template: `
    <div class="min-h-full w-full bg-[#edf3f8] px-4 sm:px-6 lg:px-10 py-6 lg:py-8">
      <div class="max-w-7xl mx-auto flex flex-col gap-6">
        <!-- Page Header -->
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div class="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#e8f2fa] text-[#003781] border border-[#c2d9ee] text-[11px] font-bold tracking-wide uppercase mb-2">
              <ai-icon name="user" [size]="12" />
              <span>Directorio & Perfiles • Usuarios DOJO 2.0</span>
            </div>
            <h1 class="text-2xl sm:text-3xl font-black tracking-tight text-[#002147]">
              Usuarios y Búsqueda de Perfiles
            </h1>
            <p class="text-xs sm:text-sm text-slate-600 mt-1">
              Consulta los usuarios registrados, busca perfiles por nombre o DNI y selecciona el usuario activo de la sesión.
            </p>
          </div>

          <div class="flex items-center gap-2.5 flex-shrink-0">
            <ai-button
              variant="secondary"
              size="sm"
              [disabled]="userService.isLoadingUsers()"
              (click)="refreshUsers()"
            >
              <ai-icon name="refresh" [size]="14" />
              <span>{{ userService.isLoadingUsers() ? 'Actualizando...' : 'Actualizar' }}</span>
            </ai-button>

            <ai-button
              variant="primary"
              size="sm"
              (click)="openCreateModal()"
            >
              <ai-icon name="plus" [size]="14" />
              <span>Nuevo Usuario</span>
            </ai-button>
          </div>
        </div>

        <!-- Search Bar Card (GET /api/v1/estados/usuarios/{search}) -->
        <div class="p-4 sm:p-5 rounded-2xl bg-white border border-[#dbe6f0] shadow-xs flex flex-col gap-3">
          <div class="flex flex-col sm:flex-row sm:items-center gap-3">
            <div class="relative flex-1">
              <ai-icon
                name="search"
                [size]="16"
                class="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
              />
              <input
                type="text"
                [ngModel]="searchTerm()"
                (ngModelChange)="searchTerm.set($event)"
                (keydown.enter)="onSearchSubmit()"
                placeholder="Buscar usuario por Nombre o DNI (ej. Diego o 1020304050)..."
                class="w-full pl-10 pr-9 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm text-[#002147] placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#003781] transition-colors"
              />
              @if (searchTerm()) {
                <button
                  type="button"
                  (click)="clearSearch()"
                  class="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-400 hover:text-[#002147] hover:bg-slate-100 cursor-pointer"
                  aria-label="Limpiar búsqueda"
                >
                  <ai-icon name="x" [size]="14" />
                </button>
              }
            </div>

            <ai-button
              variant="primary"
              size="md"
              [disabled]="userService.isSearchingProfile() || !searchTerm().trim()"
              (click)="onSearchSubmit()"
            >
              <ai-icon name="search" [size]="15" />
              <span>{{ userService.isSearchingProfile() ? 'Buscando...' : 'Buscar Perfil' }}</span>
            </ai-button>
          </div>

          <div class="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
            <span>
              Filtra la lista en vivo y consulta el perfil completo vía
              <code class="px-1.5 py-0.5 rounded bg-slate-100 text-[#003781] font-mono">GET /api/v1/estados/usuarios/&#123;search&#125;</code>
            </span>
            @if (activeSessionBanner()) {
              <span class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">
                <ai-icon name="check" [size]="12" />
                <span>{{ activeSessionBanner() }}</span>
              </span>
            }
          </div>
        </div>

        <!-- Main Grid: Left Users List + Right Profile Details -->
        <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <!-- LEFT COLUMN: Existing Users List (GET /api/v1/list/usuarios) -->
          <div class="lg:col-span-5 rounded-2xl bg-white border border-[#dbe6f0] shadow-xs overflow-hidden flex flex-col">
            <div class="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-2 bg-slate-50/60">
              <div class="flex items-center gap-2">
                <h2 class="text-sm font-bold text-[#002147]">Usuarios Registrados</h2>
                <span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-[#e8f2fa] text-[#003781]">
                  {{ filteredUsers().length }}
                </span>
              </div>
              <span class="text-[10px] font-mono text-slate-400">
                /api/v1/list/usuarios
              </span>
            </div>

            <div class="p-3 flex flex-col gap-2 max-h-[600px] overflow-y-auto">
              @if (userService.isLoadingUsers()) {
                <div class="py-12 flex flex-col items-center justify-center gap-2 text-slate-500">
                  <ai-spinner type="circle" size="md" />
                  <span class="text-xs">Cargando lista de usuarios...</span>
                </div>
              } @else if (userService.usersListError()) {
                <div class="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex flex-col gap-2">
                  <div class="flex items-center gap-2 font-semibold">
                    <ai-icon name="shield" [size]="14" class="text-red-600" />
                    <span>Error al cargar usuarios</span>
                  </div>
                  <p>{{ userService.usersListError() }}</p>
                </div>
              } @else if (filteredUsers().length === 0) {
                <div class="py-12 px-4 text-center flex flex-col items-center gap-2 text-slate-500">
                  <div class="w-10 h-10 rounded-xl bg-slate-100 text-slate-400 flex items-center justify-center">
                    <ai-icon name="user" [size]="20" />
                  </div>
                  <p class="text-xs font-semibold text-[#002147]">Sin coincidencias en la lista</p>
                  <p class="text-[11px] text-slate-500">
                    Puedes presionar "Buscar Perfil" para consultar directamente en el backend por Nombre o DNI.
                  </p>
                </div>
              } @else {
                @for (item of filteredUsers(); track item.id) {
                  <button
                    type="button"
                    (click)="selectUserFromList(item)"
                    [class]="isSelectedUser(item)
                      ? 'border-[#003781] bg-blue-50/50 ring-1 ring-[#003781]/20'
                      : 'border-slate-200 bg-white hover:border-[#003781]/50 hover:bg-slate-50/70'"
                    class="w-full text-left p-3.5 rounded-xl border transition-all cursor-pointer flex items-start gap-3 group"
                  >
                    <ai-avatar
                      role="user"
                      [name]="item.name"
                      size="md"
                      [status]="mapPresence(item.status)"
                    />

                    <div class="flex-1 min-w-0">
                      <div class="flex items-center justify-between gap-2">
                        <div class="flex items-center gap-1.5 min-w-0">
                          <span class="text-sm font-bold text-[#002147] truncate group-hover:text-[#003781]">
                            {{ item.name }}
                          </span>
                          <span class="px-1.5 py-0.2 rounded text-[10px] font-mono bg-slate-100 text-slate-500 border border-slate-200 flex-shrink-0">
                            #{{ item.id }}
                          </span>
                        </div>
                        <ai-chip [variant]="statusVariant(item.status)" size="sm">
                          {{ item.status }}
                        </ai-chip>
                      </div>

                      <p class="text-xs text-[#003781] font-medium truncate mt-0.5">
                        {{ item.role }}
                      </p>
                      <p class="text-[11px] text-slate-500 truncate mt-0.5">
                        {{ item.department }} • {{ item.email }}
                      </p>

                      @if (isActiveSessionUser(item)) {
                        <span class="inline-flex items-center gap-1 mt-1.5 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                          <ai-icon name="check" [size]="10" />
                          <span>Usuario activo en sesión</span>
                        </span>
                      }
                    </div>

                    <ai-icon
                      name="chevron-right"
                      [size]="14"
                      class="text-slate-300 group-hover:text-[#003781] mt-1 flex-shrink-0"
                    />
                  </button>
                }
              }
            </div>
          </div>

          <!-- RIGHT COLUMN: Detailed Profile Lookup Result -->
          <div class="lg:col-span-7 rounded-2xl bg-white border border-[#dbe6f0] shadow-xs overflow-hidden flex flex-col">
            <div class="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-2 bg-slate-50/60">
              <div class="flex items-center gap-2">
                <h2 class="text-sm font-bold text-[#002147]">Detalle del Perfil</h2>
                @if (userService.lastSearchQuery()) {
                  <span class="text-[11px] text-slate-500">
                    Consulta: <strong class="text-[#003781]">"{{ userService.lastSearchQuery() }}"</strong>
                  </span>
                }
              </div>
              <span class="text-[10px] font-mono text-slate-400">
                /api/v1/estados/usuarios/&#123;search&#125;
              </span>
            </div>

            <div class="p-5 sm:p-6">
              @if (userService.isSearchingProfile()) {
                <div class="py-16 flex flex-col items-center justify-center gap-2.5 text-slate-500">
                  <ai-spinner type="circle" size="md" />
                  <span class="text-xs">Consultando perfil de usuario en el backend...</span>
                </div>
              } @else if (userService.searchProfileError()) {
                <div class="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2.5">
                  <ai-icon name="shield" [size]="16" class="text-red-600 flex-shrink-0 mt-0.5" />
                  <div>
                    <p class="font-bold">No se pudo obtener el perfil</p>
                    <p class="mt-0.5">{{ userService.searchProfileError() }}</p>
                  </div>
                </div>
              } @else if (profile(); as p) {
                <div class="flex flex-col gap-5">
                  <!-- Profile Header -->
                  <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
                    <div class="flex items-center gap-3.5 min-w-0">
                      <ai-avatar
                        role="user"
                        [name]="formatFullName(p)"
                        size="lg"
                        [status]="mapPresence(p.status)"
                      />
                      <div class="min-w-0">
                        <div class="flex flex-wrap items-center gap-2">
                          <h3 class="text-lg font-extrabold text-[#002147] truncate">
                            {{ formatFullName(p) }}
                          </h3>
                          @if (p.id > 0) {
                            <span class="px-2 py-0.5 rounded text-[10px] font-mono bg-blue-50 text-[#003781] border border-blue-200">
                              ID #{{ p.id }}
                            </span>
                          }
                          <ai-chip [variant]="statusVariant(p.status)" size="sm">
                            {{ p.status }}
                          </ai-chip>
                        </div>
                        <p class="text-xs font-semibold text-[#003781] mt-0.5">
                          {{ p.role }}
                        </p>
                        <p class="text-xs text-slate-500 mt-0.5">
                          {{ p.department }} • {{ p.email }}
                          @if (p.dni) {
                            <span> • DNI: <strong class="font-mono text-slate-700">{{ p.dni }}</strong></span>
                          }
                        </p>
                      </div>
                    </div>

                    <div class="flex items-center gap-2 flex-shrink-0">
                      <ai-button
                        variant="primary"
                        size="sm"
                        [disabled]="isProfileActiveSession(p)"
                        (click)="activateProfile(p)"
                      >
                        <ai-icon name="check" [size]="14" />
                        <span>{{ isProfileActiveSession(p) ? 'Activo en sesión' : 'Usar en sesión' }}</span>
                      </ai-button>

                      <ai-button
                        variant="secondary"
                        size="sm"
                        (click)="editProfile(p)"
                      >
                        <ai-icon name="settings" [size]="14" />
                        <span>Editar</span>
                      </ai-button>
                    </div>
                  </div>

                  <!-- Quota Progress -->
                  <div class="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col gap-2.5">
                    <div class="flex items-center justify-between text-xs">
                      <span class="font-bold uppercase tracking-wider text-slate-500">Cuota de Tokens</span>
                      <span class="font-mono font-bold text-[#002147]">
                        {{ p.tokensUsed.toLocaleString() }} / {{ p.tokensQuota.toLocaleString() }}
                        <span class="text-[#003781]">({{ p.quotaPercent }}%)</span>
                      </span>
                    </div>
                    <div class="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
                      <div
                        class="h-full rounded-full bg-gradient-to-r from-[#003781] to-[#0066cc] transition-all duration-500"
                        [style.width.%]="p.quotaPercent"
                      ></div>
                    </div>
                  </div>

                  <!-- Permissions -->
                  <div class="flex flex-col gap-2">
                    <div class="flex items-center justify-between">
                      <h4 class="text-xs font-bold uppercase tracking-wider text-slate-500">
                        Permisos Asignados
                      </h4>
                      <span class="text-[11px] font-mono text-slate-400">
                        {{ p.permissions.length }} permisos
                      </span>
                    </div>

                    @if (p.permissions.length > 0) {
                      <div class="flex flex-wrap gap-1.5">
                        @for (perm of p.permissions; track perm) {
                          <span class="px-2.5 py-1 rounded-lg text-[11px] font-mono bg-blue-50/70 text-[#003781] border border-blue-200/70">
                            {{ perm }}
                          </span>
                        }
                      </div>
                    } @else {
                      <p class="text-xs text-slate-400 italic">Sin permisos registrados.</p>
                    }
                  </div>

                  <!-- Preferences -->
                  <div class="flex flex-col gap-2">
                    <h4 class="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Preferencias de Inferencia & RAG
                    </h4>

                    @if (preferenceEntries().length > 0) {
                      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        @for (entry of preferenceEntries(); track entry.key) {
                          <div class="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 text-xs">
                            <span class="text-slate-500 font-mono text-[11px] truncate">{{ entry.key }}</span>
                            <span class="font-semibold text-[#002147] font-mono text-[11px] truncate">{{ entry.value }}</span>
                          </div>
                        }
                      </div>
                    } @else {
                      <p class="text-xs text-slate-400 italic">Sin preferencias configuradas.</p>
                    }
                  </div>
                </div>
              } @else {
                <div class="py-16 px-4 text-center flex flex-col items-center gap-3 text-slate-500">
                  <div class="w-12 h-12 rounded-2xl bg-[#e8f2fa] text-[#003781] flex items-center justify-center">
                    <ai-icon name="search" [size]="22" />
                  </div>
                  <div>
                    <p class="text-sm font-bold text-[#002147]">Selecciona o busca un usuario</p>
                    <p class="text-xs text-slate-500 mt-1 max-w-sm">
                      Haz clic en un usuario de la lista o escribe un Nombre / DNI en el buscador para inspeccionar su perfil completo, permisos y preferencias.
                    </p>
                  </div>
                </div>
              }
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Create User Modal (POST /api/v1/usuario) -->
    @if (showCreateModal()) {
      <div
        class="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[95] flex items-center justify-center p-4 animate-cascade-in"
        (click)="closeCreateModal()"
      >
        <div
          class="w-full max-w-xl bg-white border border-[#dbe6f0] rounded-2xl shadow-2xl overflow-hidden flex flex-col"
          (click)="$event.stopPropagation()"
        >
          <div class="px-6 py-4 border-b border-[#dbe6f0] flex items-center justify-between">
            <div>
              <h3 class="text-base font-bold text-[#002147]">Registrar Nuevo Usuario</h3>
              <p class="text-xs text-slate-500">Envía los datos a <code class="font-mono text-[#003781]">POST /api/v1/usuario</code></p>
            </div>
            <button
              type="button"
              (click)="closeCreateModal()"
              class="p-1.5 rounded-lg text-slate-400 hover:text-[#002147] hover:bg-slate-100 cursor-pointer"
            >
              <ai-icon name="x" [size]="18" />
            </button>
          </div>

          <div class="p-6 max-h-[70vh] overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <label class="flex flex-col gap-1">
              <span class="text-xs font-semibold text-slate-600">Nombre *</span>
              <input
                type="text"
                [(ngModel)]="newUserForm.name"
                placeholder="Ej. Laura"
                class="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-[#002147] focus:outline-none focus:bg-white focus:border-[#003781]"
              />
            </label>

            <label class="flex flex-col gap-1">
              <span class="text-xs font-semibold text-slate-600">Apellido *</span>
              <input
                type="text"
                [(ngModel)]="newUserForm.lastName"
                placeholder="Ej. Méndez"
                class="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-[#002147] focus:outline-none focus:bg-white focus:border-[#003781]"
              />
            </label>

            <label class="flex flex-col gap-1">
              <span class="text-xs font-semibold text-slate-600">DNI *</span>
              <input
                type="text"
                [(ngModel)]="newUserForm.dni"
                placeholder="Ej. 1020304050"
                class="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-[#002147] focus:outline-none focus:bg-white focus:border-[#003781]"
              />
            </label>

            <label class="flex flex-col gap-1">
              <span class="text-xs font-semibold text-slate-600">Correo electrónico *</span>
              <input
                type="email"
                [(ngModel)]="newUserForm.email"
                placeholder="laura.mendez@dojo.corp"
                class="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-[#002147] focus:outline-none focus:bg-white focus:border-[#003781]"
              />
            </label>

            <label class="flex flex-col gap-1">
              <span class="text-xs font-semibold text-slate-600">Rol</span>
              <input
                type="text"
                [(ngModel)]="newUserForm.role"
                placeholder="Ingeniera SRE · DOJO 2.0"
                class="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-[#002147] focus:outline-none focus:bg-white focus:border-[#003781]"
              />
            </label>

            <label class="flex flex-col gap-1">
              <span class="text-xs font-semibold text-slate-600">Departamento</span>
              <input
                type="text"
                [(ngModel)]="newUserForm.department"
                placeholder="Infraestructura & Cloud"
                class="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-[#002147] focus:outline-none focus:bg-white focus:border-[#003781]"
              />
            </label>

            <label class="flex flex-col gap-1">
              <span class="text-xs font-semibold text-slate-600">Estado</span>
              <select
                [(ngModel)]="newUserForm.status"
                class="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-[#002147] focus:outline-none focus:bg-white focus:border-[#003781]"
              >
                <option value="active">active</option>
                <option value="busy">busy</option>
                <option value="inactive">inactive</option>
              </select>
            </label>

            <label class="flex flex-col gap-1">
              <span class="text-xs font-semibold text-slate-600">Cuota de Tokens</span>
              <input
                type="number"
                min="0"
                step="10000"
                [(ngModel)]="newUserForm.tokensQuota"
                class="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-[#002147] focus:outline-none focus:bg-white focus:border-[#003781]"
              />
            </label>

            <label class="flex flex-col gap-1 sm:col-span-2">
              <span class="text-xs font-semibold text-slate-600">Permisos (separados por coma)</span>
              <input
                type="text"
                [(ngModel)]="newUserForm.permissionsCsv"
                placeholder="infra:read, rag:query"
                class="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs font-mono text-[#002147] focus:outline-none focus:bg-white focus:border-[#003781]"
              />
            </label>

            <label class="flex flex-col gap-1 sm:col-span-2">
              <span class="text-xs font-semibold text-slate-600">Avatar URL (opcional)</span>
              <input
                type="url"
                [(ngModel)]="newUserForm.avatarUrl"
                placeholder="https://..."
                class="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-[#002147] focus:outline-none focus:bg-white focus:border-[#003781]"
              />
            </label>
          </div>

          @if (createError()) {
            <div class="px-6 py-2.5 bg-red-50 border-t border-red-200 text-xs text-red-700">
              {{ createError() }}
            </div>
          }

          <div class="px-6 py-3.5 border-t border-[#dbe6f0] bg-slate-50 flex items-center justify-end gap-2">
            <ai-button variant="secondary" size="sm" (click)="closeCreateModal()">
              <span>Cancelar</span>
            </ai-button>
            <ai-button
              variant="primary"
              size="sm"
              [disabled]="userService.isSaving()"
              (click)="submitCreateUser()"
            >
              <span>{{ userService.isSaving() ? 'Guardando...' : 'Guardar Usuario' }}</span>
            </ai-button>
          </div>
        </div>
      </div>
    }
  `
})
export class UsersDirectoryComponent implements OnInit {
  protected readonly userService = inject(UserService);
  private readonly settingsService = inject(SettingsService);

  protected readonly searchTerm = signal<string>('');
  protected readonly selectedListUserId = signal<number | null>(null);
  protected readonly activeSessionBanner = signal<string | null>(null);

  protected readonly showCreateModal = signal<boolean>(false);
  protected readonly createError = signal<string | null>(null);

  protected newUserForm = this.createEmptyForm();

  protected readonly profile = this.userService.searchedProfile;

  protected readonly filteredUsers = computed(() => {
    const query = this.searchTerm().trim().toLowerCase();
    const list = this.userService.usersList();
    if (!query) return list;

    return list.filter(
      (item) =>
        item.name.toLowerCase().includes(query) ||
        item.email.toLowerCase().includes(query) ||
        item.role.toLowerCase().includes(query) ||
        item.department.toLowerCase().includes(query) ||
        String(item.id) === query
    );
  });

  protected readonly preferenceEntries = computed(() => {
    const current = this.profile();
    if (!current?.preferences) return [];
    return Object.entries(current.preferences).map(([key, val]) => ({
      key,
      value: typeof val === 'boolean' ? (val ? 'Activado' : 'Desactivado') : String(val)
    }));
  });

  ngOnInit(): void {
    void this.initDirectory();
  }

  private async initDirectory(): Promise<void> {
    const list = await this.userService.loadUsersList();
    if (list.length > 0 && !this.profile()) {
      await this.selectUserFromList(list[0]);
    }
  }

  protected async refreshUsers(): Promise<void> {
    await this.userService.loadUsersList();
  }

  protected async onSearchSubmit(): Promise<void> {
    const query = this.searchTerm().trim();
    if (!query) return;
    this.selectedListUserId.set(null);
    const result = await this.userService.searchUserProfile(query);
    if (result?.id) {
      this.selectedListUserId.set(result.id);
    }
  }

  protected clearSearch(): void {
    this.searchTerm.set('');
  }

  protected async selectUserFromList(item: UserListItem): Promise<void> {
    this.selectedListUserId.set(item.id);
    const result = await this.userService.searchUserProfile(item.name, item.id);

    // If backend search matches by first name rather than full name, retry once with the first token.
    if (!result && item.name.includes(' ')) {
      const firstToken = item.name.trim().split(/\s+/)[0];
      if (firstToken && firstToken !== item.name.trim()) {
        await this.userService.searchUserProfile(firstToken, item.id);
      }
    }
  }

  protected isSelectedUser(item: UserListItem): boolean {
    if (this.selectedListUserId() === item.id) return true;
    const p = this.profile();
    if (!p) return false;
    return (p.id > 0 && p.id === item.id) || (!!p.email && p.email.toLowerCase() === item.email.toLowerCase());
  }

  protected isActiveSessionUser(item: UserListItem): boolean {
    const active = this.userService.user();
    return (
      (active.id > 0 && active.id === item.id) ||
      (!!active.email && active.email.toLowerCase() === item.email.toLowerCase())
    );
  }

  protected isProfileActiveSession(profile: AppUser): boolean {
    const active = this.userService.user();
    return (
      (active.id > 0 && profile.id > 0 && active.id === profile.id) ||
      (!!active.email && !!profile.email && active.email.toLowerCase() === profile.email.toLowerCase())
    );
  }

  protected activateProfile(profile: AppUser): void {
    this.userService.setActiveUser(profile);
    this.activeSessionBanner.set(`Usuario activo cambiado a ${this.formatFullName(profile)}`);
    setTimeout(() => this.activeSessionBanner.set(null), 3500);
  }

  protected editProfile(profile: AppUser): void {
    this.userService.setActiveUser(profile);
    this.settingsService.open('profile');
  }

  protected openCreateModal(): void {
    this.newUserForm = this.createEmptyForm();
    this.createError.set(null);
    this.showCreateModal.set(true);
  }

  protected closeCreateModal(): void {
    this.showCreateModal.set(false);
  }

  protected async submitCreateUser(): Promise<void> {
    if (!this.newUserForm.name.trim() || !this.newUserForm.email.trim()) {
      this.createError.set('Nombre y correo electrónico son obligatorios.');
      return;
    }

    this.createError.set(null);
    const permissions = this.newUserForm.permissionsCsv
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean);

    const result = await this.userService.saveUser({
      id: 0,
      name: this.newUserForm.name.trim(),
      lastName: this.newUserForm.lastName.trim(),
      dni: this.newUserForm.dni.trim(),
      role: this.newUserForm.role.trim() || 'Usuario DOJO 2.0',
      email: this.newUserForm.email.trim(),
      department: this.newUserForm.department.trim() || 'Sistemas TI',
      avatarUrl: this.newUserForm.avatarUrl.trim(),
      status: this.newUserForm.status || 'active',
      tokensQuota: Number(this.newUserForm.tokensQuota) || 100000,
      quotaPercent: 0,
      permissions: permissions.length ? permissions : ['infra:read'],
      preferences: this.settingsService.getCurrentPreferences()
    });

    if (!result.success) {
      this.createError.set(result.error || 'No fue posible registrar el usuario.');
      return;
    }

    this.showCreateModal.set(false);
    await this.userService.loadUsersList();
    const lookupKey = this.newUserForm.dni.trim() || this.newUserForm.name.trim();
    if (lookupKey) {
      await this.userService.searchUserProfile(lookupKey, result.user.id || undefined);
    }
  }

  protected formatFullName(user: AppUser): string {
    return [user.name, user.lastName].map((s) => s?.trim()).filter(Boolean).join(' ') || 'Usuario DOJO';
  }

  protected mapPresence(status: string): 'online' | 'busy' | 'offline' {
    const normalized = (status || '').toLowerCase();
    if (normalized === 'busy' || normalized === 'ocupado') return 'busy';
    if (normalized === 'inactive' || normalized === 'offline' || normalized === 'disabled') return 'offline';
    return 'online';
  }

  protected statusVariant(status: string): 'success' | 'warning' | 'default' {
    const normalized = (status || '').toLowerCase();
    if (normalized === 'active' || normalized === 'online') return 'success';
    if (normalized === 'busy') return 'warning';
    return 'default';
  }

  private createEmptyForm() {
    return {
      name: '',
      lastName: '',
      dni: '',
      email: '',
      role: '',
      department: '',
      status: 'active',
      tokensQuota: 100000,
      permissionsCsv: 'infra:read, rag:query',
      avatarUrl: ''
    };
  }
}
