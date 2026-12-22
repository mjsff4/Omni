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
 */
class RigBootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (!RigLauncher.isRigMode(context)) return
    try {
      when (intent.action) {
        Intent.ACTION_BOOT_COMPLETED -> scheduleOpen(context)
        ACTION_OPEN -> {
          RigLauncher.wakeScreen(context, SCREEN_ON_MS)
          val opened = RigLauncher.open(context)
          if (!opened) showOpenNotification(context)
          Log.i(RigLauncher.TAG, "Rig mode after start-up: " + if (opened) "opened the app" else "posted the open notification")
        }
      }
    } catch (error: Exception) {
      Log.w(RigLauncher.TAG, "Could not open the app after start-up", error)
    }
  }

  private fun scheduleOpen(context: Context) {
    val open = Intent(context, RigBootReceiver::class.java).setAction(ACTION_OPEN)
    val pending = PendingIntent.getBroadcast(context, REQUEST_OPEN, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    val alarms = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    val at = SystemClock.elapsedRealtime() + OPEN_DELAY_MS
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !alarms.canScheduleExactAlarms()) {
      alarms.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, pending)
    } else {
      alarms.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, pending)
    }
    Log.i(RigLauncher.TAG, "Rig mode is on: opening the app in 45 s")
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

  private companion object {
    const val ACTION_OPEN = "expo.modules.tcfdrig.OPEN"
    const val CHANNEL_ID = "tcfd_rig_boot"
    const val OPEN_DELAY_MS = 45_000L
    const val SCREEN_ON_MS = 30_000L
    const val REQUEST_OPEN = 7091
    const val REQUEST_LAUNCH = 7092
  }
}
