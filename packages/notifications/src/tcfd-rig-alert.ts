/**
 * TCFD MDT (Mjsff4 fork): rig standby and the dispatch alert.
 *
 * The fork has no push notifications, so while rig mode is on the app keeps itself running with a small ongoing
 * notification (notifee's foreground service). That keeps its timers going in the background, and
 * `patches/tcfd/rig-standby.patch` keeps the live connection open while `globalThis.tcfdRigStandby.active` is set.
 *
 * Push-to-talk uses the same foreground service and stops it when the channel closes: the patch then calls `resume`.
 */
import { logger } from '@resgrid/core';
import { releaseScreen, wakeAndOpen } from '@resgrid/core/device/tcfd-rig-device';
import { translate } from '@resgrid/i18n';
import { Platform } from 'react-native';

const STANDBY_ID = 'tcfd-rig-standby';
const ALERT_ID = 'tcfd-rig-dispatch';
const STANDBY_CHANNEL_ID = 'tcfd_rig_standby';
const ALERT_CHANNEL_ID = 'tcfd_rig_dispatch';
const ALERT_SOUND = 'moderncallemergency';
const ALERT_VIBRATION = [300, 600, 300, 600, 300, 600];
/** The tone and the forced-on screen stop after this; the alert on the board stays until it is acknowledged. */
const ALERT_MS = 2 * 60 * 1000;

type Notifee = typeof import('@notifee/react-native');

interface RigStandbyFlag {
  active: boolean;
  resume: () => void;
}

const shared = globalThis as { tcfdRigStandby?: RigStandbyFlag };

const load = (): Notifee | null => {
  if (Platform.OS !== 'android') return null;

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('@notifee/react-native') as Notifee;
  } catch {
    return null;
  }
};

let serviceRegistered = false;

/** Shows the ongoing notification when it is missing (first start, or push-to-talk stopped the shared service). */
export async function ensureRigStandby(): Promise<void> {
  const mod = load();

  if (!mod || !shared.tcfdRigStandby?.active) return;
  const notifee = mod.default;

  try {
    const displayed = await notifee.getDisplayedNotifications();

    if (displayed.some((item) => item.id === STANDBY_ID)) return;

    if (!serviceRegistered) {
      // The service lives as long as this promise is pending; stopForegroundService() ends it.
      notifee.registerForegroundService(() => new Promise<void>(() => undefined));
      serviceRegistered = true;
    }

    await notifee.createChannel({ id: STANDBY_CHANNEL_ID, name: translate('tcfd_rig.standby_channel'), importance: mod.AndroidImportance.LOW, vibration: false });

    if (!shared.tcfdRigStandby?.active) return;
    await notifee.displayNotification({
      id: STANDBY_ID,
      title: translate('tcfd_rig.standby_title'),
      body: translate('tcfd_rig.standby_body'),
      android: { channelId: STANDBY_CHANNEL_ID, asForegroundService: true, ongoing: true, onlyAlertOnce: true, smallIcon: 'ic_launcher', pressAction: { id: 'default', launchActivity: 'default' } },
    });
    logger.info({ message: 'Rig standby on' });
  } catch (error) {
    logger.warn({ message: 'Could not start rig standby', context: { error } });
  }
}

/** Keeps the app and its live connection running in the background. */
export async function startRigStandby(): Promise<void> {
  shared.tcfdRigStandby = { active: true, resume: () => void ensureRigStandby() };
  await ensureRigStandby();
}

export async function stopRigStandby(): Promise<void> {
  if (!shared.tcfdRigStandby?.active) return;
  shared.tcfdRigStandby = undefined;

  try {
    const notifee = load()?.default;
    const displayed = (await notifee?.getDisplayedNotifications()) ?? [];

    // Without ours on screen the service belongs to push-to-talk: leave it running.
    if (displayed.some((item) => item.id === STANDBY_ID)) await notifee?.stopForegroundService();
    logger.info({ message: 'Rig standby off' });
  } catch (error) {
    logger.warn({ message: 'Could not stop rig standby', context: { error } });
  }
}

export interface RigDispatchAlert {
  title: string;
  body: string;
}

/** A new dispatch: tone, vibration, screen on, and the app opened (by itself, or through the full-screen notification). */
export async function alertRigDispatch({ title, body }: RigDispatchAlert): Promise<void> {
  const mod = load();

  if (!mod) return;
  const opened = await wakeAndOpen(ALERT_MS);

  try {
    await mod.default.createChannel({
      id: ALERT_CHANNEL_ID,
      name: translate('tcfd_rig.dispatch_channel'),
      importance: mod.AndroidImportance.HIGH,
      sound: ALERT_SOUND,
      vibration: true,
      vibrationPattern: ALERT_VIBRATION,
      bypassDnd: true,
      lights: true,
      visibility: mod.AndroidVisibility.PUBLIC,
    });
    await mod.default.displayNotification({
      id: ALERT_ID,
      title,
      body,
      android: {
        channelId: ALERT_CHANNEL_ID,
        category: mod.AndroidCategory.ALARM,
        visibility: mod.AndroidVisibility.PUBLIC,
        importance: mod.AndroidImportance.HIGH,
        sound: ALERT_SOUND,
        vibrationPattern: ALERT_VIBRATION,
        loopSound: true,
        lightUpScreen: true,
        fullScreenAction: { id: 'default', launchActivity: 'default' },
        pressAction: { id: 'default', launchActivity: 'default' },
        smallIcon: 'ic_launcher',
        autoCancel: true,
        timeoutAfter: ALERT_MS,
      },
    });
  } catch (error) {
    logger.warn({ message: 'Could not post the rig dispatch notification', context: { error } });
  }
  logger.info({ message: 'Rig dispatch alert raised', context: { opened } });
}

/** The crew acknowledged the alert, or its call closed: silence it and let the screen turn off normally. */
export async function clearRigDispatchAlert(): Promise<void> {
  void releaseScreen();
  await load()
    ?.default.cancelNotification(ALERT_ID)
    .catch(() => undefined);
}
