/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/stores/useAdminStore.ts
import { create } from 'zustand';
import { adminManager } from '../api/AdminManager';
// S-data-21 (phlix-mobile-data-006): error slots go through the code-first
// apiErrorMessage choke point (MW-022 law), never raw Error.message passthrough.
import { apiErrorMessage } from '../api/client';
import { Library } from '../types/media';
import type {
  AdminUser,
  CreateUserInput,
  UpdateUserInput,
  UserStatus,
  ScanJob,
  CreateLibraryInput,
  UpdateLibraryInput,
  NowPlayingSession,
  TopUser,
  TopMedia,
  StorageStat,
  ActivityEntry,
  Plugin,
  PluginDetail,
  CatalogResponse,
  AuthProvider,
  AuthProviderConfigSchema,
  ServerSettings,
  Backup,
  BackupSchedule,
  UpdateBackupScheduleInput,
  LogFile,
  LogTail,
  FsListing,
  RelayHealth,
  NetworkHealth,
  ActiveStream,
  MaintenanceTaskEntry,
  MaintenanceJob,
  MaintenanceActionResult,
  MetricsSnapshot,
  MetricsHistoryBucket,
  LiveConnection,
  RouteStat,
  RelayStatus,
  RelayToggleResult,
  RelayPingResult,
} from '../types/admin';
import type {
  CreateUserResult,
  ResetPasswordResult,
  CreateLibraryResult,
  JobTriggerResult,
  AuthProviderToggleResult,
} from '../api/AdminManager';

/**
 * Admin store (slice E6a). Holds the Dashboard data, the admin user list and the
 * library list, plus all admin mutators. Convention (matches useProfileStore):
 *   - LOADERS swallow errors into `error` (screens render an ErrorView/retry).
 *   - MUTATORS set `error` AND rethrow so the calling screen can surface an Alert.
 * Section-scoped loading/error flags keep the three surfaces independent so a
 * dashboard refresh does not flicker the users list (E6b) and vice-versa.
 */
interface AdminState {
  // Dashboard
  nowPlaying: NowPlayingSession[];
  topUsers: TopUser[];
  topMedia: TopMedia[];
  storage: StorageStat[];
  activity: ActivityEntry[];
  dashboardLoading: boolean;
  dashboardError: string | null;

  // Users
  users: AdminUser[];
  usersLoading: boolean;
  usersError: string | null;

  // Libraries
  libraries: Library[];
  librariesLoading: boolean;
  librariesError: string | null;

  // Plugins (E10c)
  plugins: Plugin[];
  pluginsLoading: boolean;
  pluginsError: string | null;
  catalog: CatalogResponse | null;
  catalogLoading: boolean;
  catalogError: string | null;

  // Auth providers (E10c)
  authProviders: AuthProvider[];
  authProvidersLoading: boolean;
  authProvidersError: string | null;

  // Server settings (E10c)
  serverSettings: ServerSettings | null;
  serverSettingsLoading: boolean;
  serverSettingsError: string | null;

  // Backups (E10d)
  backups: Backup[];
  backupsLoading: boolean;
  backupsError: string | null;
  backupSchedule: BackupSchedule | null;
  backupScheduleLoading: boolean;
  backupScheduleError: string | null;

  // Logs (E10d)
  logFiles: LogFile[];
  logFilesLoading: boolean;
  logFilesError: string | null;
  currentTail: LogTail | null;
  tailLoading: boolean;
  tailError: string | null;

  // FS browse (E10d)
  fsListing: FsListing | null;
  fsLoading: boolean;
  fsError: string | null;
  // The folder the FS browser was asked to "pick" — set by AdminFsBrowse in
  // pick mode, read + cleared by AdminLibraries to append to its paths input.
  fsPickedPath: string | null;

  // Health (S-mobile-once-37)
  relayHealth: RelayHealth | null;
  networkHealth: NetworkHealth | null;
  healthLoading: boolean;
  healthError: string | null;

  // Active streams (S-mobile-once-37) — per-profile view
  activeStreams: ActiveStream[];
  activeStreamsLoading: boolean;
  activeStreamsError: string | null;

  // Maintenance (S-mobile-once-37)
  maintenanceTasks: MaintenanceTaskEntry[];
  maintenanceJobs: MaintenanceJob[];
  maintenanceLoading: boolean;
  maintenanceError: string | null;

  // Metrics (S-mobile-once-37)
  metricsSnapshot: MetricsSnapshot | null;
  metricsHistory: MetricsHistoryBucket[];
  metricsConnections: LiveConnection[];
  metricsRoutes: RouteStat[];
  metricsLoading: boolean;
  metricsError: string | null;

  // Relay control (S-mobile-once-37)
  relayStatus: RelayStatus | null;
  relayStatusLoading: boolean;
  relayStatusError: string | null;

  // Dashboard actions
  loadDashboard: () => Promise<void>;

  // User actions
  loadUsers: (status?: UserStatus) => Promise<void>;
  createUser: (input: CreateUserInput) => Promise<CreateUserResult>;
  updateUser: (id: string, input: UpdateUserInput) => Promise<void>;
  deleteUser: (id: string) => Promise<void>;
  setUserAdmin: (id: string, isAdmin: boolean) => Promise<void>;
  resetPassword: (id: string) => Promise<ResetPasswordResult>;
  approveUser: (id: string) => Promise<void>;
  disableUser: (id: string) => Promise<void>;
  rejectUser: (id: string) => Promise<void>;

  // Library actions
  loadLibraries: () => Promise<void>;
  createLibrary: (input: CreateLibraryInput) => Promise<CreateLibraryResult>;
  updateLibrary: (id: string, input: UpdateLibraryInput) => Promise<void>;
  deleteLibrary: (id: string) => Promise<void>;
  scanLibrary: (id: string) => Promise<JobTriggerResult>;
  rescanLibrary: (id: string) => Promise<JobTriggerResult>;
  matchMetadata: (id: string) => Promise<JobTriggerResult>;
  getScanStatus: (id: string) => Promise<ScanJob | null>;
  getScanHistory: (id: string, limit?: number) => Promise<ScanJob[]>;

  // Plugin actions (E10c)
  loadPlugins: () => Promise<void>;
  getPlugin: (name: string) => Promise<PluginDetail>;
  installPlugin: (url: string) => Promise<PluginDetail>;
  updatePluginSettings: (
    name: string,
    settings: Record<string, unknown>
  ) => Promise<PluginDetail>;
  enablePlugin: (name: string) => Promise<void>;
  disablePlugin: (name: string) => Promise<void>;
  uninstallPlugin: (name: string) => Promise<void>;
  loadCatalog: () => Promise<void>;
  addCatalogSource: (url: string) => Promise<void>;
  removeCatalogSource: (url: string) => Promise<void>;

  // Auth provider actions (E10c)
  loadAuthProviders: () => Promise<void>;
  enableAuthProvider: (name: string) => Promise<AuthProviderToggleResult>;
  disableAuthProvider: (name: string) => Promise<AuthProviderToggleResult>;
  getAuthProviderConfigSchema: (
    name: string
  ) => Promise<AuthProviderConfigSchema>;

  // Server settings actions (E10c)
  loadServerSettings: () => Promise<void>;
  updateServerSettings: (
    settings: Record<string, unknown>
  ) => Promise<ServerSettings>;

  // Backup actions (E10d)
  loadBackups: () => Promise<void>;
  loadBackupSchedule: () => Promise<void>;
  createBackup: (label?: string) => Promise<Backup>;
  deleteBackup: (id: string) => Promise<void>;
  restoreBackup: (id: string) => Promise<void>;
  uploadBackupS3: (id: string) => Promise<void>;
  updateBackupSchedule: (
    input: UpdateBackupScheduleInput
  ) => Promise<BackupSchedule>;

  // Log actions (E10d)
  loadLogFiles: () => Promise<void>;
  tailLog: (file: string, lines?: number) => Promise<void>;
  tailAllLogs: (lines?: number) => Promise<void>;

  // FS browse actions (E10d)
  browseFs: (path?: string) => Promise<void>;
  setFsPickedPath: (path: string) => void;
  clearFsPickedPath: () => void;

  // Health actions (S-mobile-once-37)
  loadHealth: () => Promise<void>;

  // Active streams actions (S-mobile-once-37)
  loadActiveStreams: (profileId: string) => Promise<void>;

  // Maintenance actions (S-mobile-once-37) — loaders swallow, run* rethrow
  loadMaintenanceTasks: () => Promise<void>;
  loadMaintenanceJobs: (limit?: number, task?: string) => Promise<void>;
  runMaintenanceAction: (
    action: () => Promise<MaintenanceActionResult>,
    fallback: string
  ) => Promise<MaintenanceActionResult>;
  runStorageSnapshot: () => Promise<MaintenanceActionResult>;
  runReapScanJobs: (olderThanSeconds?: number) => Promise<MaintenanceActionResult>;
  runReapTranscodeJobs: (olderThanSeconds?: number) => Promise<MaintenanceActionResult>;
  runCleanupOrphanedStats: (limit?: number) => Promise<MaintenanceActionResult>;
  runDedupePaths: (input?: { apply?: boolean; batch_size?: number }) => Promise<MaintenanceActionResult>;

  // Metrics actions (S-mobile-once-37)
  loadMetrics: () => Promise<void>;

  // Relay control actions (S-mobile-once-37) — ping/toggle rethrow
  loadRelayStatus: () => Promise<void>;
  enableRelay: () => Promise<RelayToggleResult>;
  disableRelay: () => Promise<RelayToggleResult>;
  pingRelay: () => Promise<RelayPingResult>;

  /**
   * Drop every cached admin row WITHOUT any server call (S-mdata-002, the
   * M-MOBILE-18 law in src/store/serverScope.ts): users, nowPlaying, server
   * settings, backups, logs, metrics and relay state are all addressed to
   * the ACTIVE server, so a hub server switch must evict them in the same
   * frame the server identity moves. The screens' loaders re-fire against
   * the new server; every loading flag returns to false so none of them is
   * latched behind a stale in-flight.
   */
  reset: () => void;
}

/**
 * S-mdata-002 (finding mobile-data-002): every data/loading/error slot in
 * one module-level seed, per .claude/rules/zustand-stores.md (the
 * usePlayerStore.ts pattern), so `reset()` can restore the full initial
 * state. The rails it seeds are all server-addressed caches — this store
 * is part of the server-switch sweep (src/store/serverScope.ts).
 */
const initialState = {
  nowPlaying: [] as NowPlayingSession[],
  topUsers: [] as TopUser[],
  topMedia: [] as TopMedia[],
  storage: [] as StorageStat[],
  activity: [] as ActivityEntry[],
  dashboardLoading: false,
  dashboardError: null as string | null,

  users: [] as AdminUser[],
  usersLoading: false,
  usersError: null as string | null,

  libraries: [] as Library[],
  librariesLoading: false,
  librariesError: null as string | null,

  plugins: [] as Plugin[],
  pluginsLoading: false,
  pluginsError: null as string | null,
  catalog: null as CatalogResponse | null,
  catalogLoading: false,
  catalogError: null as string | null,

  authProviders: [] as AuthProvider[],
  authProvidersLoading: false,
  authProvidersError: null as string | null,

  serverSettings: null as ServerSettings | null,
  serverSettingsLoading: false,
  serverSettingsError: null as string | null,

  backups: [] as Backup[],
  backupsLoading: false,
  backupsError: null as string | null,
  backupSchedule: null as BackupSchedule | null,
  backupScheduleLoading: false,
  backupScheduleError: null as string | null,

  logFiles: [] as LogFile[],
  logFilesLoading: false,
  logFilesError: null as string | null,
  currentTail: null as LogTail | null,
  tailLoading: false,
  tailError: null as string | null,

  fsListing: null as FsListing | null,
  fsLoading: false,
  fsError: null as string | null,
  fsPickedPath: null as string | null,

  relayHealth: null as RelayHealth | null,
  networkHealth: null as NetworkHealth | null,
  healthLoading: false,
  healthError: null as string | null,

  activeStreams: [] as ActiveStream[],
  activeStreamsLoading: false,
  activeStreamsError: null as string | null,

  maintenanceTasks: [] as MaintenanceTaskEntry[],
  maintenanceJobs: [] as MaintenanceJob[],
  maintenanceLoading: false,
  maintenanceError: null as string | null,

  metricsSnapshot: null as MetricsSnapshot | null,
  metricsHistory: [] as MetricsHistoryBucket[],
  metricsConnections: [] as LiveConnection[],
  metricsRoutes: [] as RouteStat[],
  metricsLoading: false,
  metricsError: null as string | null,

  relayStatus: null as RelayStatus | null,
  relayStatusLoading: false,
  relayStatusError: null as string | null,
};

export const useAdminStore = create<AdminState>((set, get) => ({
  ...initialState,

  // ── Dashboard ──
  loadDashboard: async () => {
    set({ dashboardLoading: true, dashboardError: null });
    try {
      const [nowPlaying, topUsers, topMedia, storage, activity] = await Promise.all([
        adminManager.getNowPlaying(),
        adminManager.getDashboardTopUsers(),
        adminManager.getDashboardTopMedia(),
        adminManager.getDashboardStorage(),
        adminManager.getActivity(),
      ]);
      set({
        nowPlaying,
        topUsers,
        topMedia,
        storage,
        activity,
        dashboardLoading: false,
      });
    } catch (error) {
      set({
        dashboardError: apiErrorMessage(error, 'Failed to load dashboard'),
        dashboardLoading: false,
      });
    }
  },

  // ── Users ──
  loadUsers: async (status?: UserStatus) => {
    set({ usersLoading: true, usersError: null });
    try {
      const users = await adminManager.getUsers(status);
      set({ users, usersLoading: false });
    } catch (error) {
      set({
        usersError: apiErrorMessage(error, 'Failed to load users'),
        usersLoading: false,
      });
    }
  },

  createUser: async (input: CreateUserInput) => {
    set({ usersError: null });
    try {
      const result = await adminManager.createUser(input);
      await get().loadUsers();
      return result;
    } catch (error) {
      set({ usersError: apiErrorMessage(error, 'Failed to create user') });
      throw error;
    }
  },

  updateUser: async (id: string, input: UpdateUserInput) => {
    set({ usersError: null });
    try {
      await adminManager.updateUser(id, input);
      const refreshed = await adminManager.getUser(id);
      set((state) => ({
        users: state.users.map((u) => (u.id === id ? refreshed : u)),
      }));
    } catch (error) {
      set({ usersError: apiErrorMessage(error, 'Failed to update user') });
      throw error;
    }
  },

  deleteUser: async (id: string) => {
    set({ usersError: null });
    try {
      await adminManager.deleteUser(id);
      set((state) => ({ users: state.users.filter((u) => u.id !== id) }));
    } catch (error) {
      set({ usersError: apiErrorMessage(error, 'Failed to delete user') });
      throw error;
    }
  },

  setUserAdmin: async (id: string, isAdmin: boolean) => {
    set({ usersError: null });
    try {
      await adminManager.setUserAdmin(id, isAdmin);
      set((state) => ({
        users: state.users.map((u) =>
          u.id === id ? { ...u, is_admin: isAdmin } : u
        ),
      }));
    } catch (error) {
      set({ usersError: apiErrorMessage(error, 'Failed to change admin status') });
      throw error;
    }
  },

  resetPassword: async (id: string) => {
    set({ usersError: null });
    try {
      return await adminManager.resetPassword(id);
    } catch (error) {
      set({ usersError: apiErrorMessage(error, 'Failed to reset password') });
      throw error;
    }
  },

  approveUser: async (id: string) => {
    set({ usersError: null });
    try {
      await adminManager.approveUser(id);
      set((state) => ({
        users: state.users.map((u) =>
          u.id === id ? { ...u, status: 'active' as UserStatus } : u
        ),
      }));
    } catch (error) {
      set({ usersError: apiErrorMessage(error, 'Failed to approve user') });
      throw error;
    }
  },

  disableUser: async (id: string) => {
    set({ usersError: null });
    try {
      await adminManager.disableUser(id);
      set((state) => ({
        users: state.users.map((u) =>
          u.id === id ? { ...u, status: 'disabled' as UserStatus } : u
        ),
      }));
    } catch (error) {
      set({ usersError: apiErrorMessage(error, 'Failed to disable user') });
      throw error;
    }
  },

  rejectUser: async (id: string) => {
    set({ usersError: null });
    try {
      await adminManager.rejectUser(id);
      set((state) => ({ users: state.users.filter((u) => u.id !== id) }));
    } catch (error) {
      set({ usersError: apiErrorMessage(error, 'Failed to reject user') });
      throw error;
    }
  },

  // ── Libraries ──
  loadLibraries: async () => {
    set({ librariesLoading: true, librariesError: null });
    try {
      const libraries = await adminManager.getLibraries();
      set({ libraries, librariesLoading: false });
    } catch (error) {
      set({
        librariesError: apiErrorMessage(error, 'Failed to load libraries'),
        librariesLoading: false,
      });
    }
  },

  createLibrary: async (input: CreateLibraryInput) => {
    set({ librariesError: null });
    try {
      const result = await adminManager.createLibrary(input);
      await get().loadLibraries();
      return result;
    } catch (error) {
      set({ librariesError: apiErrorMessage(error, 'Failed to create library') });
      throw error;
    }
  },

  updateLibrary: async (id: string, input: UpdateLibraryInput) => {
    set({ librariesError: null });
    try {
      await adminManager.updateLibrary(id, input);
      const refreshed = await adminManager.getLibrary(id);
      set((state) => ({
        libraries: state.libraries.map((l) => (l.id === id ? refreshed : l)),
      }));
    } catch (error) {
      set({ librariesError: apiErrorMessage(error, 'Failed to update library') });
      throw error;
    }
  },

  deleteLibrary: async (id: string) => {
    set({ librariesError: null });
    try {
      await adminManager.deleteLibrary(id);
      set((state) => ({
        libraries: state.libraries.filter((l) => l.id !== id),
      }));
    } catch (error) {
      set({ librariesError: apiErrorMessage(error, 'Failed to delete library') });
      throw error;
    }
  },

  scanLibrary: async (id: string) => {
    set({ librariesError: null });
    try {
      return await adminManager.scanLibrary(id);
    } catch (error) {
      set({ librariesError: apiErrorMessage(error, 'Failed to start scan') });
      throw error;
    }
  },

  rescanLibrary: async (id: string) => {
    set({ librariesError: null });
    try {
      return await adminManager.rescanLibrary(id);
    } catch (error) {
      set({ librariesError: apiErrorMessage(error, 'Failed to start rescan') });
      throw error;
    }
  },

  matchMetadata: async (id: string) => {
    set({ librariesError: null });
    try {
      return await adminManager.matchMetadata(id);
    } catch (error) {
      set({ librariesError: apiErrorMessage(error, 'Failed to start metadata match') });
      throw error;
    }
  },

  getScanStatus: async (id: string) => {
    try {
      return await adminManager.getScanStatus(id);
    } catch (error) {
      set({ librariesError: apiErrorMessage(error, 'Failed to load scan status') });
      throw error;
    }
  },

  getScanHistory: async (id: string, limit?: number) => {
    try {
      return await adminManager.getScanHistory(id, limit);
    } catch (error) {
      set({ librariesError: apiErrorMessage(error, 'Failed to load scan history') });
      throw error;
    }
  },

  // ── Plugins (E10c) ──
  loadPlugins: async () => {
    set({ pluginsLoading: true, pluginsError: null });
    try {
      const plugins = await adminManager.getPlugins();
      set({ plugins, pluginsLoading: false });
    } catch (error) {
      set({
        pluginsError: apiErrorMessage(error, 'Failed to load plugins'),
        pluginsLoading: false,
      });
    }
  },

  getPlugin: async (name: string) => {
    set({ pluginsError: null });
    try {
      return await adminManager.getPlugin(name);
    } catch (error) {
      set({ pluginsError: apiErrorMessage(error, 'Failed to load plugin') });
      throw error;
    }
  },

  installPlugin: async (url: string) => {
    set({ pluginsError: null });
    try {
      const plugin = await adminManager.installPlugin(url);
      await get().loadPlugins();
      return plugin;
    } catch (error) {
      set({ pluginsError: apiErrorMessage(error, 'Failed to install plugin') });
      throw error;
    }
  },

  updatePluginSettings: async (
    name: string,
    settings: Record<string, unknown>
  ) => {
    set({ pluginsError: null });
    try {
      const updated = await adminManager.updatePluginSettings(name, settings);
      // Reflect the refreshed enabled/settings in the list row.
      set((state) => ({
        plugins: state.plugins.map((p) =>
          p.name === name ? { ...p, ...updated } : p
        ),
      }));
      return updated;
    } catch (error) {
      set({ pluginsError: apiErrorMessage(error, 'Failed to save plugin settings') });
      throw error;
    }
  },

  enablePlugin: async (name: string) => {
    set({ pluginsError: null });
    try {
      await adminManager.enablePlugin(name);
      set((state) => ({
        plugins: state.plugins.map((p) =>
          p.name === name ? { ...p, enabled: true } : p
        ),
      }));
    } catch (error) {
      set({ pluginsError: apiErrorMessage(error, 'Failed to enable plugin') });
      throw error;
    }
  },

  disablePlugin: async (name: string) => {
    set({ pluginsError: null });
    try {
      await adminManager.disablePlugin(name);
      set((state) => ({
        plugins: state.plugins.map((p) =>
          p.name === name ? { ...p, enabled: false } : p
        ),
      }));
    } catch (error) {
      set({ pluginsError: apiErrorMessage(error, 'Failed to disable plugin') });
      throw error;
    }
  },

  uninstallPlugin: async (name: string) => {
    set({ pluginsError: null });
    try {
      await adminManager.uninstallPlugin(name);
      set((state) => ({
        plugins: state.plugins.filter((p) => p.name !== name),
      }));
    } catch (error) {
      set({ pluginsError: apiErrorMessage(error, 'Failed to uninstall plugin') });
      throw error;
    }
  },

  loadCatalog: async () => {
    set({ catalogLoading: true, catalogError: null });
    try {
      const catalog = await adminManager.getPluginCatalog();
      set({ catalog, catalogLoading: false });
    } catch (error) {
      set({
        catalogError: apiErrorMessage(error, 'Failed to load catalog'),
        catalogLoading: false,
      });
    }
  },

  addCatalogSource: async (url: string) => {
    set({ catalogError: null });
    try {
      await adminManager.addCatalogSource(url);
      await get().loadCatalog();
    } catch (error) {
      set({ catalogError: apiErrorMessage(error, 'Failed to add source') });
      throw error;
    }
  },

  removeCatalogSource: async (url: string) => {
    set({ catalogError: null });
    try {
      await adminManager.removeCatalogSource(url);
      await get().loadCatalog();
    } catch (error) {
      set({ catalogError: apiErrorMessage(error, 'Failed to remove source') });
      throw error;
    }
  },

  // ── Auth providers (E10c) ──
  loadAuthProviders: async () => {
    set({ authProvidersLoading: true, authProvidersError: null });
    try {
      const authProviders = await adminManager.getAuthProviders();
      set({ authProviders, authProvidersLoading: false });
    } catch (error) {
      set({
        authProvidersError: apiErrorMessage(error, 'Failed to load auth providers'),
        authProvidersLoading: false,
      });
    }
  },

  enableAuthProvider: async (name: string) => {
    set({ authProvidersError: null });
    try {
      const result = await adminManager.enableAuthProvider(name);
      await get().loadAuthProviders();
      return result;
    } catch (error) {
      set({
        authProvidersError: apiErrorMessage(error, 'Failed to enable provider'),
      });
      throw error;
    }
  },

  disableAuthProvider: async (name: string) => {
    set({ authProvidersError: null });
    try {
      const result = await adminManager.disableAuthProvider(name);
      await get().loadAuthProviders();
      return result;
    } catch (error) {
      set({
        authProvidersError: apiErrorMessage(error, 'Failed to disable provider'),
      });
      throw error;
    }
  },

  getAuthProviderConfigSchema: async (name: string) => {
    set({ authProvidersError: null });
    try {
      return await adminManager.getAuthProviderConfigSchema(name);
    } catch (error) {
      set({
        authProvidersError: apiErrorMessage(error, 'Failed to load config schema'),
      });
      throw error;
    }
  },

  // ── Server settings (E10c) ──
  loadServerSettings: async () => {
    set({ serverSettingsLoading: true, serverSettingsError: null });
    try {
      const serverSettings = await adminManager.getServerSettings();
      set({ serverSettings, serverSettingsLoading: false });
    } catch (error) {
      set({
        serverSettingsError: apiErrorMessage(error, 'Failed to load settings'),
        serverSettingsLoading: false,
      });
    }
  },

  updateServerSettings: async (settings: Record<string, unknown>) => {
    set({ serverSettingsError: null });
    try {
      const updated = await adminManager.updateServerSettings(settings);
      set({ serverSettings: updated });
      return updated;
    } catch (error) {
      set({ serverSettingsError: apiErrorMessage(error, 'Failed to save settings') });
      throw error;
    }
  },

  // ── Backups (E10d) ──
  loadBackups: async () => {
    set({ backupsLoading: true, backupsError: null });
    try {
      const backups = await adminManager.listBackups();
      set({ backups, backupsLoading: false });
    } catch (error) {
      set({
        backupsError: apiErrorMessage(error, 'Failed to load backups'),
        backupsLoading: false,
      });
    }
  },

  loadBackupSchedule: async () => {
    set({ backupScheduleLoading: true, backupScheduleError: null });
    try {
      const backupSchedule = await adminManager.getBackupSchedule();
      set({ backupSchedule, backupScheduleLoading: false });
    } catch (error) {
      set({
        backupScheduleError: apiErrorMessage(error, 'Failed to load schedule'),
        backupScheduleLoading: false,
      });
    }
  },

  createBackup: async (label?: string) => {
    set({ backupsError: null });
    try {
      const backup = await adminManager.createBackup(label);
      await get().loadBackups();
      return backup;
    } catch (error) {
      set({ backupsError: apiErrorMessage(error, 'Failed to create backup') });
      throw error;
    }
  },

  deleteBackup: async (id: string) => {
    set({ backupsError: null });
    try {
      await adminManager.deleteBackup(id);
      set((state) => ({ backups: state.backups.filter((b) => b.id !== id) }));
    } catch (error) {
      set({ backupsError: apiErrorMessage(error, 'Failed to delete backup') });
      throw error;
    }
  },

  restoreBackup: async (id: string) => {
    set({ backupsError: null });
    try {
      await adminManager.restoreBackup(id);
    } catch (error) {
      set({ backupsError: apiErrorMessage(error, 'Failed to restore backup') });
      throw error;
    }
  },

  uploadBackupS3: async (id: string) => {
    set({ backupsError: null });
    try {
      await adminManager.uploadBackupS3(id);
    } catch (error) {
      set({ backupsError: apiErrorMessage(error, 'Failed to upload backup to S3') });
      throw error;
    }
  },

  updateBackupSchedule: async (input: UpdateBackupScheduleInput) => {
    set({ backupScheduleError: null });
    try {
      const backupSchedule = await adminManager.updateBackupSchedule(input);
      set({ backupSchedule });
      return backupSchedule;
    } catch (error) {
      set({
        backupScheduleError: apiErrorMessage(error, 'Failed to save schedule'),
      });
      throw error;
    }
  },

  // ── Logs (E10d) ──
  loadLogFiles: async () => {
    set({ logFilesLoading: true, logFilesError: null });
    try {
      const logFiles = await adminManager.getLogFiles();
      set({ logFiles, logFilesLoading: false });
    } catch (error) {
      set({
        logFilesError: apiErrorMessage(error, 'Failed to load log files'),
        logFilesLoading: false,
      });
    }
  },

  tailLog: async (file: string, lines?: number) => {
    set({ tailLoading: true, tailError: null });
    try {
      const currentTail = await adminManager.tailLog(file, lines);
      set({ currentTail, tailLoading: false });
    } catch (error) {
      set({
        tailError: apiErrorMessage(error, 'Failed to tail log'),
        tailLoading: false,
      });
    }
  },

  tailAllLogs: async (lines?: number) => {
    set({ tailLoading: true, tailError: null });
    try {
      const currentTail = await adminManager.tailAllLogs(lines);
      set({ currentTail, tailLoading: false });
    } catch (error) {
      set({
        tailError: apiErrorMessage(error, 'Failed to tail logs'),
        tailLoading: false,
      });
    }
  },

  // ── FS browse (E10d) ──
  browseFs: async (path?: string) => {
    set({ fsLoading: true, fsError: null });
    try {
      const fsListing = await adminManager.browseFs(path);
      set({ fsListing, fsLoading: false });
    } catch (error) {
      set({
        fsError: apiErrorMessage(error, 'Failed to browse directory'),
        fsLoading: false,
      });
    }
  },

  setFsPickedPath: (path: string) => set({ fsPickedPath: path }),

  clearFsPickedPath: () => set({ fsPickedPath: null }),

  // ── Health (S-mobile-once-37) ──
  loadHealth: async () => {
    set({ healthLoading: true, healthError: null });
    try {
      const [relayHealth, networkHealth] = await Promise.all([
        adminManager.getRelayHealth(),
        adminManager.getNetworkHealth(),
      ]);
      set({ relayHealth, networkHealth, healthLoading: false });
    } catch (error) {
      set({
        healthError: apiErrorMessage(error, 'Failed to load server health'),
        healthLoading: false,
      });
    }
  },

  // ── Active streams (S-mobile-once-37) ──
  loadActiveStreams: async (profileId: string) => {
    set({ activeStreamsLoading: true, activeStreamsError: null });
    try {
      const res = await adminManager.getActiveStreams(profileId);
      set({ activeStreams: res.active_streams, activeStreamsLoading: false });
    } catch (error) {
      set({
        activeStreamsError: apiErrorMessage(error, 'Failed to load active streams'),
        activeStreamsLoading: false,
      });
    }
  },

  // ── Maintenance (S-mobile-once-37) ──
  loadMaintenanceTasks: async () => {
    set({ maintenanceLoading: true, maintenanceError: null });
    try {
      const maintenanceTasks = await adminManager.getMaintenanceTasks();
      set({ maintenanceTasks, maintenanceLoading: false });
    } catch (error) {
      set({
        maintenanceError: apiErrorMessage(error, 'Failed to load maintenance tasks'),
        maintenanceLoading: false,
      });
    }
  },

  loadMaintenanceJobs: async (limit?: number, task?: string) => {
    set({ maintenanceLoading: true, maintenanceError: null });
    try {
      const maintenanceJobs = await adminManager.getMaintenanceJobs(limit, task);
      set({ maintenanceJobs, maintenanceLoading: false });
    } catch (error) {
      set({
        maintenanceError: apiErrorMessage(error, 'Failed to load maintenance jobs'),
        maintenanceLoading: false,
      });
    }
  },

  // Shared runner for the five quick actions: clear error, fire, surface
  // failures via maintenanceError AND rethrow (mutator law), then refresh the
  // job list so queued runs become visible without a manual reload.
  runMaintenanceAction: async (
    action: () => Promise<MaintenanceActionResult>,
    fallback: string
  ): Promise<MaintenanceActionResult> => {
    set({ maintenanceError: null });
    try {
      const result = await action();
      await get().loadMaintenanceJobs();
      return result;
    } catch (error) {
      set({ maintenanceError: apiErrorMessage(error, fallback) });
      throw error;
    }
  },

  runStorageSnapshot: async () =>
    get().runMaintenanceAction(
      () => adminManager.runStorageSnapshot(),
      'Failed to queue storage snapshot'
    ),

  runReapScanJobs: async (olderThanSeconds?: number) =>
    get().runMaintenanceAction(
      () => adminManager.runReapScanJobs(olderThanSeconds),
      'Failed to reap scan jobs'
    ),

  runReapTranscodeJobs: async (olderThanSeconds?: number) =>
    get().runMaintenanceAction(
      () => adminManager.runReapTranscodeJobs(olderThanSeconds),
      'Failed to reap transcode jobs'
    ),

  runCleanupOrphanedStats: async (limit?: number) =>
    get().runMaintenanceAction(
      () => adminManager.runCleanupOrphanedStats(limit),
      'Failed to clean up orphaned stats'
    ),

  runDedupePaths: async (input?: { apply?: boolean; batch_size?: number }) =>
    get().runMaintenanceAction(
      () => adminManager.dedupePaths(input),
      'Failed to queue path dedupe'
    ),

  // ── Metrics (S-mobile-once-37) ──
  loadMetrics: async () => {
    set({ metricsLoading: true, metricsError: null });
    try {
      const [metricsSnapshot, metricsHistory, metricsConnections, metricsRoutes] =
        await Promise.all([
          adminManager.getMetricsSnapshot(),
          adminManager.getMetricsHistory(),
          adminManager.getMetricsConnections(),
          adminManager.getMetricsRoutes(),
        ]);
      set({ metricsSnapshot, metricsHistory, metricsConnections, metricsRoutes, metricsLoading: false });
    } catch (error) {
      set({
        metricsError: apiErrorMessage(error, 'Failed to load metrics'),
        metricsLoading: false,
      });
    }
  },

  // ── Relay control (S-mobile-once-37) ──
  loadRelayStatus: async () => {
    set({ relayStatusLoading: true, relayStatusError: null });
    try {
      const relayStatus = await adminManager.getRelayStatus();
      set({ relayStatus, relayStatusLoading: false });
    } catch (error) {
      set({
        relayStatusError: apiErrorMessage(error, 'Failed to load relay status'),
        relayStatusLoading: false,
      });
    }
  },

  enableRelay: async () => {
    set({ relayStatusError: null });
    try {
      const result = await adminManager.enableRelay();
      await get().loadRelayStatus();
      return result;
    } catch (error) {
      set({ relayStatusError: apiErrorMessage(error, 'Failed to enable relay') });
      throw error;
    }
  },

  disableRelay: async () => {
    set({ relayStatusError: null });
    try {
      const result = await adminManager.disableRelay();
      await get().loadRelayStatus();
      return result;
    } catch (error) {
      set({ relayStatusError: apiErrorMessage(error, 'Failed to disable relay') });
      throw error;
    }
  },

  // A down relay answers 409 and the api client rejects it: callers see a
  // thrown error whose message is the server's, plus relayStatusError set.
  pingRelay: async () => {
    set({ relayStatusError: null });
    try {
      return await adminManager.pingRelay();
    } catch (error) {
      set({ relayStatusError: apiErrorMessage(error, 'Relay ping failed') });
      throw error;
    }
  },

  // S-mdata-002 (finding mobile-data-002): local eviction only, no server
  // call — the hub server switch (src/store/serverScope.ts cascade) drops
  // every admin row addressed to the previous server in the same frame.
  // S-mdata-026 law: fresh rail per reset — the module-level seed arrays in
  // initialState are copied by slot, so every array rail is re-allocated
  // with a literal here and must never be handed out again (syncplayStore.ts
  // law). The loading flags return to false so no surface is latched behind
  // a stale in-flight while its screen re-fires the loader against the new
  // server.
  reset: () =>
    set({
      ...initialState,
      nowPlaying: [],
      topUsers: [],
      topMedia: [],
      storage: [],
      activity: [],
      users: [],
      libraries: [],
      plugins: [],
      authProviders: [],
      backups: [],
      logFiles: [],
      activeStreams: [],
      maintenanceTasks: [],
      maintenanceJobs: [],
      metricsHistory: [],
      metricsConnections: [],
      metricsRoutes: [],
    }),
}));
