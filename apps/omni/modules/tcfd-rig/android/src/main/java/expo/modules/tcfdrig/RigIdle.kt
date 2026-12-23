package expo.modules.tcfdrig

import android.app.Activity
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.Window

/**
 * Brings rig mode back after it was turned off and nobody has touched the tablet for [IDLE_MS]: calls raise no alert
 * while it is off, and it is easy to forget. Checked by [RigBootReceiver] with an alarm, because the app's own timers stop
 * with the screen off. Another app in front with the screen on counts as someone using the tablet (say, navigation); the
 * screensaver does not.
 */
internal object RigIdle {
  const val CHECK_MS = 60_000L
  private const val IDLE_MS = 10 * 60_000L
  private const val HOLD_CPU_MS = 60_000L

  @Volatile private var lastUseAt = SystemClock.elapsedRealtime()
  @Volatile private var inFront = false
  @Volatile private var dreaming = false
  private var dreamReceiver: BroadcastReceiver? = null

  /** Tells the running app to turn rig mode on; null while its JavaScript is not running. */
  @Volatile var onReturn: (() -> Unit)? = null

  fun touched() {
    lastUseAt = SystemClock.elapsedRealtime()
  }

  fun isDue(context: Context): Boolean {
    val power = context.getSystemService(Context.POWER_SERVICE) as PowerManager
    if (power.isInteractive && !dreaming && !inFront) touched()
    return SystemClock.elapsedRealtime() - lastUseAt >= IDLE_MS
  }

  /** Turns rig mode on. When the app does not follow, the standby check that comes after opens it. */
  fun bringBack(context: Context) {
    Log.i(RigLauncher.TAG, "Nobody touched the tablet for ${IDLE_MS / 60_000} min: rig mode is coming back")
    RigLauncher.setLeft(context, false)
    RigLauncher.setReturning(context, true)
    RigLauncher.setRigMode(context, true)
    val power = context.getSystemService(Context.POWER_SERVICE) as PowerManager
    // Long enough for the app to start standby, which then holds the processor itself.
    power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "tcfd:rig-return").acquire(HOLD_CPU_MS)
    onReturn?.invoke()
  }

  fun watchDreams(context: Context) {
    if (dreamReceiver != null) return
    val receiver = object : BroadcastReceiver() {
      override fun onReceive(context: Context, intent: Intent) {
        dreaming = intent.action == Intent.ACTION_DREAMING_STARTED
      }
    }
    val filter = IntentFilter(Intent.ACTION_DREAMING_STARTED).apply { addAction(Intent.ACTION_DREAMING_STOPPED) }
    context.registerReceiver(receiver, filter)
    dreamReceiver = receiver
  }

  /** The app came to the front: that is someone using it, and from now on its window reports every touch. */
  fun enterFront(activity: Activity?) {
    inFront = true
    touched()
    activity?.runOnUiThread {
      val window = activity.window
      val callback = window?.callback
      if (callback != null && callback !is TouchCallback) window.callback = TouchCallback(callback)
    }
  }

  fun leaveFront() {
    inFront = false
  }

  private class TouchCallback(private val inner: Window.Callback) : Window.Callback by inner {
    override fun dispatchTouchEvent(event: MotionEvent?): Boolean {
      touched()
      return inner.dispatchTouchEvent(event)
    }

    override fun dispatchKeyEvent(event: KeyEvent?): Boolean {
      touched()
      return inner.dispatchKeyEvent(event)
    }
  }
}
