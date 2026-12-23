package expo.modules.tcfdrig

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.SystemClock
import android.util.Log

/**
 * Opens the app after the tablet starts, when rig mode was on. It waits 45 s: opened the moment the ZX70 finished
 * starting, the app crashed while the modem, GPS and Google services were still coming up. Where Android does not let
 * the app open itself, a full-screen notification does (it opens the app with the screen off, else shows a banner).
 *
 * It is also rig mode's watchdog. Android can end the app at any time (a Play Store update of the system WebView does)
 * and then brings back only its background services, which show no dispatch alert. So once a minute this checks that rig
 * standby is running, and opens the app when it is not. While rig mode is off, the same alarm brings it back once the
 * tablet has been left alone ([RigIdle]).
 */
class RigBootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    try {
      if (!RigLauncher.isRigMode(context)) {
        if (!RigLauncher.hasLeftRigMode(context)) return
        if (RigIdle.isDue(context)) {
          RigIdle.bringBack(context)
          scheduleCheck(context, RETURN_CHECK_MS)
        } else {
          scheduleCheck(context, RigIdle.CHECK_MS)
        }
        return
      }
      when (intent.action) {
        Intent.ACTION_BOOT_COMPLETED -> scheduleCheck(context, BOOT_DELAY_MS, force = true)
        ACTION_CHECK -> {
          if (RigLauncher.isStandbyRunning() && !intent.getBooleanExtra(EXTRA_FORCE, false)) {
            RigLauncher.setFailedOpens(context, 0)
            scheduleCheck(context, CHECK_MS)
            return
          }
          val failed = RigLauncher.failedOpens(context) + 1
          RigLauncher.setFailedOpens(context, failed)
          scheduleCheck(context, if (failed <= QUICK_TRIES) CHECK_MS else SLOW_CHECK_MS)
          RigLauncher.wakeScreen(context, SCREEN_ON_MS)
          val opened = RigLauncher.open(context)
          if (!opened) showOpenNotification(context)
          Log.i(RigLauncher.TAG, "Rig standby was not running: " + if (opened) "opened the app" else "posted the open notification")
        }
      }
    } catch (error: Exception) {
      Log.w(RigLauncher.TAG, "Could not open the app", error)
    }
  }

  private fun showOpenNotification(context: Context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val launch = RigLauncher.launchPendingIntent(context, REQUEST_LAUNCH) ?: return
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    manager.createNotificationChannel(NotificationChannel(CHANNEL_ID, "Rig start-up", NotificationManager.IMPORTANCE_HIGH))
    val notification = Notification.Builder(context, CHANNEL_ID)
      .setSmallIcon(context.applicationInfo.icon)
      .setContentTitle("Rig mode")
      .setContentText("Tap to open the rig board")
      .setCategory(Notification.CATEGORY_ALARM)
      .setContentIntent(launch)
      .setFullScreenIntent(launch, true)
      .setAutoCancel(true)
      .build()
    manager.notify(REQUEST_LAUNCH, notification)
  }

  internal companion object {
    /** Checks on the app after [delayMs], even when its process is gone by then. [force] opens it whatever the check says. */
    fun scheduleCheck(context: Context, delayMs: Long, force: Boolean = false) {
      val pending = checkIntent(context, force)
      val alarms = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
      val at = SystemClock.elapsedRealtime() + delayMs
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !alarms.canScheduleExactAlarms()) {
        alarms.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, pending)
      } else {
        alarms.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, pending)
      }
      if (force) Log.i(RigLauncher.TAG, "Rig mode is on: opening the app in ${delayMs / 1000} s")
    }

    fun cancelChecks(context: Context) {
      (context.getSystemService(Context.ALARM_SERVICE) as AlarmManager).cancel(checkIntent(context, false))
    }

    private fun checkIntent(context: Context, force: Boolean): PendingIntent {
      val check = Intent(context, RigBootReceiver::class.java).setAction(ACTION_CHECK).putExtra(EXTRA_FORCE, force)
      return PendingIntent.getBroadcast(context, REQUEST_CHECK, check, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    const val CHECK_MS = 60_000L
    const val BOOT_DELAY_MS = 45_000L

    /** Time for the app to turn rig mode on by itself before it is opened. */
    private const val RETURN_CHECK_MS = 20_000L

    private const val ACTION_CHECK = "expo.modules.tcfdrig.CHECK"
    private const val EXTRA_FORCE = "force"
    private const val SLOW_CHECK_MS = 15 * 60_000L
    private const val QUICK_TRIES = 3
    private const val CHANNEL_ID = "tcfd_rig_boot"
    private const val SCREEN_ON_MS = 30_000L
    private const val REQUEST_CHECK = 7091
    private const val REQUEST_LAUNCH = 7092
  }
}
