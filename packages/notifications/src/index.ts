// @resgrid/notifications (layer L3) — push (native / web / Electron), notifee channels and iOS categories, the event
// code parser and deep-link resolver, the foreground push modal store, desktop toasts, the Novu inbox configuration,
// badge handling, in-app notification sounds and notifications scheduled on the device itself (the unit's status
// timer, reminders for known due times) (omni-plan §7.6, D17, §10.2a; resgrid-realtime-push skill).
// Imports only config, models, core, i18n, api and offline among Omni packages; the session, routes and check-in
// action are injected with configureNotifications().
//
// The local-notification pieces are re-exported through one statement at the end: Oxlint's readable spacing wants a
// blank line between top-level statements, which the export sorter removes.
import {
  LOCAL_NOTIFICATION_KINDS,
  type LocalNotification,
  type LocalNotificationData,
  localNotificationId,
  type LocalNotificationKind,
  type LocalNotificationSet,
  openLocalNotification,
  readLocalNotificationData,
  REMINDER_TARGET_KINDS,
  type ReminderTargetKind,
} from './local-notification-data';
import {
  cancelAllLocalNotifications,
  ensureLocalNotificationsCancelled,
  type ExactAlarmAccess,
  type ExactAlarmAccessView,
  getExactAlarmAccess,
  requestExactAlarmAccess,
  syncLocalNotifications,
  useExactAlarmAccess,
} from './local-notifications';
import { LOCAL_REMINDERS_MAX, type LocalReminder, type LocalReminderData, planReminderSync, reminderIdentifier, type ReminderSyncPlan, type ScheduledReminderLike, wantedReminders } from './local-reminder-plan';
import { cancelLocalReminder, cancelLocalRemindersByPrefix, reconcileLocalReminders, scheduleLocalReminder } from './local-reminders';

export { type AlertChannel, type AlertDescriptor, type AlertSuppressor, clearAlertSuppressorsForTests, isAlertSuppressed, registerAlertSuppressor } from './alert-suppression';

// Badge, channels and the rest stay alphabetical across this break (quiet alerts above: a dispatcher on break).
export { clearBadgeCount, useClearBadgeOnForeground } from './badge';
export {
  ANDROID_CHANNEL_IDS,
  ANDROID_CHANNELS,
  type AndroidChannelOptions,
  androidChannelsFor,
  type AndroidChannelSpec,
  buildIosCategories,
  CHANNEL_LIGHT_COLOR,
  CHANNEL_VIBRATION_PATTERN,
  type ChannelKind,
  CHECK_IN_ACTION_ID,
  DESK_ANDROID_CHANNELS,
  IOS_CATEGORY_IDS,
  type IosCategoryId,
  type IosCategoryOptions,
  type IosCategorySpec,
  STATUS_TIMER_CATEGORY_ID,
  STATUS_TIMER_CHANNEL,
  VIEW_ACTION_ID,
} from './channels';
export {
  configureNotifications,
  getNotificationsDependencies,
  getPushSubjectKind,
  getSoundSet,
  hasDeskSounds,
  hasStatusTimerNotifications,
  type NotificationsDependencies,
  type NotificationsSession,
  type PushSubjectKind,
  resetNotificationsConfigurationForTests,
  type WebPushFirebaseConfig,
} from './configure';
export { DEEP_LINK_MAX_ATTEMPTS, DEEP_LINK_RETRY_DELAY_MS, navigateToNotificationTarget, openNotification, type OpenNotificationOptions } from './deep-links';
export {
  type DesktopNotificationPayload,
  type ElectronNotificationsBridge,
  getElectronNotificationsBridge,
  initializeDesktopNotifications,
  resetDesktopNotificationsForTests,
  showDesktopNotification,
} from './desktop-notifications';
export {
  categoryForEventCode,
  extractPushNotificationData,
  isCriticalEventCode,
  type NotificationKind,
  type NotificationRequestLike,
  type NotificationTarget,
  type ParsedEventCode,
  parseEventCode,
  type ParseEventCodeOptions,
  type PushCategory,
  resolveNotificationTarget,
} from './event-codes';
export { configureNotificationSounds, KIND_SOUNDS, type NotificationSoundAssets, type NotificationSoundRequest, notificationSoundService, soundForNotification } from './notification-sound';
export {
  buildNovuSubscriberId,
  inboxItemTarget,
  isNovuInboxEnabled,
  NOVU_PLACEHOLDER_CONFIG,
  type NovuInboxConfig,
  type NovuInboxItemLike,
  type NovuServerConfig,
  type NovuSubscriberKind,
  resolveNovuInboxConfig,
  type ResolveNovuInboxConfigInput,
  resolveNovuSubscriberKind,
  selectNovuSubscriberHash,
} from './novu';
export { NotificationsInboxProvider, type NotificationsInboxProviderProps, openInboxItem, useInboxUnreadCount, useNovuInboxConfig, type UseNovuInboxConfigInput, useUnitSubscriberHash } from './novu-provider';
export { type ParsedNotification, parseNotificationData, type PushNotificationData, type PushNotificationModalState, type ShowNotificationOptions, usePushNotificationModalStore } from './push-modal-store';
export { pushNotificationService, usePushNotifications } from './push-notification';

// This device's push registration as Settings, the alerts-off banner and the Sentry context show it; alphabetical across this break.
export { getPushRegistrationStatus, type PushPermissionState, type PushRegistrationBlock, type PushRegistrationStatus, usePushRegistrationStatus } from './push-status';

// The push token the server took, for subscribers that follow it (the Dispatch desk); alphabetical across this break.
export {
  clearRegisteredPushToken,
  getRegisteredPushToken,
  notifyPushTokenRegistered,
  onPushTokenRegistered,
  type PushPlatformId,
  type PushTokenListener,
  type RegisteredPushToken,
  resetPushTokenListenersForTests,
} from './push-token-listeners';
export type { PushNotificationService, PushRegistrationTrigger, RegisterOptions, SignedOutNoticeContent, UsePushNotificationsResult } from './push-types';
export {
  createMemoryNotificationsKv,
  NATIVE_PUSH_PENDING_SIGN_OUTS_KEY,
  NATIVE_PUSH_REGISTRATION_KEY,
  NATIVE_PUSH_STALE_REGISTRATIONS_KEY,
  type NotificationsKv,
  PENDING_SIGN_OUT_MAX_AGE_MS,
  type StoredNativePushRegistration,
} from './registration-storage';
export {
  CUSTOM_TONE_COUNT,
  CUSTOM_TONES,
  type CustomTone,
  DESK_EVENT_SOUNDS,
  DESK_PUSH_SOUND_TYPES,
  DESK_SOUND_FALLBACKS,
  DESK_SOUNDS,
  type DeskSound,
  type DeskSoundEvent,
  EXTRA_CHANNEL_SOUNDS,
  IOS_DESK_SOUND_ALIASES,
  IOS_SERVER_SOUND_ALIASES,
  isDeskSound,
  MODERN_SOUNDS,
  type ModernSound,
  type NotificationSound,
  PUSH_SOUND_TYPE_SOUNDS,
  PUSH_SOUND_TYPES,
  type PushSoundTypeName,
  type PushSoundTypeValue,
  SOUND_SETS,
  soundForDeskEvent,
  soundForSet,
  soundForSoundType,
  type SoundSet,
  soundSetSounds,
} from './sounds';

// Notifications scheduled on the device itself (the unit's status timer, reminders for known due times)
export {
  cancelAllLocalNotifications,
  cancelLocalReminder,
  cancelLocalRemindersByPrefix,
  ensureLocalNotificationsCancelled,
  type ExactAlarmAccess,
  type ExactAlarmAccessView,
  getExactAlarmAccess,
  LOCAL_NOTIFICATION_KINDS,
  LOCAL_REMINDERS_MAX,
  type LocalNotification,
  type LocalNotificationData,
  localNotificationId,
  type LocalNotificationKind,
  type LocalNotificationSet,
  type LocalReminder,
  type LocalReminderData,
  openLocalNotification,
  planReminderSync,
  readLocalNotificationData,
  reconcileLocalReminders,
  REMINDER_TARGET_KINDS,
  reminderIdentifier,
  type ReminderSyncPlan,
  type ReminderTargetKind,
  requestExactAlarmAccess,
  type ScheduledReminderLike,
  scheduleLocalReminder,
  syncLocalNotifications,
  useExactAlarmAccess,
  wantedReminders,
};

// TCFD MDT (Mjsff4 fork): rig standby and the dispatch alert
export { alertRigDispatch, clearRigDispatchAlert, ensureRigStandby, type RigDispatchAlert, startRigStandby, stopRigStandby } from './tcfd-rig-alert';
