package expo.modules.tcfdrig

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import android.util.Log

/** What the module and the boot receiver share: the rig mode flag, waking the screen and bringing the app forward. */
internal object RigLauncher {
  const val TAG = "TcfdRig"
  private const val PREFS_NAME = "tcfd_rig"
  private const val KEY_RIG_MODE = "rig_mode"
  private const val KEY_FAILED_OPENS = "failed_opens"
  private const val KEY_LEFT = "left_rig_mode"
  private const val KEY_RETURNING = "returning"

  private var wakeLock: PowerManager.WakeLock? = null
  private var cpuLock: PowerManager.WakeLock? = null

  fun setRigMode(context: Context, on: Boolean) {
    context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit().putBoolean(KEY_RIG_MODE, on).apply()
  }

  /** Keeps the processor running with the screen off, so the live connection and the call checks do not stall. */
  @Synchronized
  fun holdCpu(context: Context, on: Boolean) {
    if (!on) {
      cpuLock?.let { if (it.isHeld) it.release() }
      cpuLock = null
    } else if (cpuLock == null) {
      val power = context.getSystemService(Context.POWER_SERVICE) as PowerManager
      cpuLock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "tcfd:rig-standby").apply {
        setReferenceCounted(false)
        acquire()
      }
    }
  }

  /** True while rig standby runs in this process. A process Android restarted without the app's screens never sets it. */
  @Synchronized
  fun isStandbyRunning(): Boolean = cpuLock != null

  /** Rig mode was turned off on this tablet and should come back by itself ([RigIdle]). */
  fun hasLeftRigMode(context: Context): Boolean = prefs(context).getBoolean(KEY_LEFT, false)

  /** Rig mode is coming back by itself, but the app's own switch (in JavaScript) has not followed yet. */
  fun isReturning(context: Context): Boolean = prefs(context).getBoolean(KEY_RETURNING, false)

  fun setLeft(context: Context, left: Boolean) {
    prefs(context).edit().putBoolean(KEY_LEFT, left).apply()
  }

  fun setReturning(context: Context, returning: Boolean) {
    prefs(context).edit().putBoolean(KEY_RETURNING, returning).apply()
  }

  private fun prefs(context: Context) = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

  /** How often in a row the app was opened without standby starting (say, signed out). */
  fun failedOpens(context: Context): Int = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).getInt(KEY_FAILED_OPENS, 0)

  fun setFailedOpens(context: Context, count: Int) {
    context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit().putInt(KEY_FAILED_OPENS, count).apply()
  }

  fun isRigMode(context: Context): Boolean = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).getBoolean(KEY_RIG_MODE, false)

  fun canOpenFromBackground(context: Context): Boolean = Build.VERSION.SDK_INT < Build.VERSION_CODES.Q || Settings.canDrawOverlays(context)

  private fun launchIntent(context: Context): Intent? =
    context.packageManager.getLaunchIntentForPackage(context.packageName)?.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED)

  fun launchPendingIntent(context: Context, requestCode: Int): PendingIntent? =
    launchIntent(context)?.let { PendingIntent.getActivity(context, requestCode, it, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE) }

  /** Turns the screen on and keeps it on for [timeoutMs], or until [releaseScreen]. */
  @Suppress("DEPRECATION")
  @Synchronized
  fun wakeScreen(context: Context, timeoutMs: Long) {
    releaseScreen()
    val power = context.getSystemService(Context.POWER_SERVICE) as PowerManager
    wakeLock = power.newWakeLock(PowerManager.SCREEN_BRIGHT_WAKE_LOCK or PowerManager.ACQUIRE_CAUSES_WAKEUP or PowerManager.ON_AFTER_RELEASE, "tcfd:rig-alert").apply {
      setReferenceCounted(false)
      acquire(timeoutMs)
    }
  }

  @Synchronized
  fun releaseScreen() {
    wakeLock?.let { if (it.isHeld) it.release() }
    wakeLock = null
  }

  /** Brings the app to the front. False when Android will not allow it from the background. */
  fun open(context: Context): Boolean {
    if (!canOpenFromBackground(context)) return false
    return try {
      val intent = launchIntent(context) ?: return false
      context.startActivity(intent)
      true
    } catch (error: Exception) {
      Log.w(TAG, "Could not open the app", error)
      false
    }
  }
}
