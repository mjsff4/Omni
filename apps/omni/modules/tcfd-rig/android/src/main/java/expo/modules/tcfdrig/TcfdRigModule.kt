package expo.modules.tcfdrig

import android.content.Context
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** TCFD MDT (Mjsff4 fork): what rig mode needs from Android. JS side: `@resgrid/core/device/tcfd-rig-device`. */
class TcfdRigModule : Module() {
  private val context: Context?
    get() = appContext.reactContext?.applicationContext

  override fun definition() = ModuleDefinition {
    Name("TcfdRig")

    Events(EVENT_RETURN)

    OnCreate {
      context?.let { RigIdle.watchDreams(it) }
      RigIdle.onReturn = { sendEvent(EVENT_RETURN) }
    }

    OnDestroy { RigIdle.onReturn = null }

    OnActivityEntersForeground { RigIdle.enterFront(appContext.currentActivity) }

    OnActivityEntersBackground { RigIdle.leaveFront() }

    // True when rig mode came back by itself and the app must still turn its own switch on.
    AsyncFunction("isReturningAsync") { context?.let { RigLauncher.isReturning(it) } ?: false }

    // Remembered for the boot receiver. While on, the app shows over the lock screen and turns the screen on when opened.
    AsyncFunction("setRigModeAsync") { on: Boolean ->
      val target = context ?: return@AsyncFunction false
      // The app starting with its switch still off is not someone turning rig mode off.
      if (!on && RigLauncher.isReturning(target)) return@AsyncFunction false
      val left = !on && (RigLauncher.isRigMode(target) || RigLauncher.hasLeftRigMode(target))
      if (on) RigLauncher.setReturning(target, false)
      RigLauncher.setLeft(target, left)
      RigIdle.touched()
      RigLauncher.setRigMode(target, on)
      RigLauncher.holdCpu(target, on)
      RigLauncher.setFailedOpens(target, 0)
      if (on || left) RigBootReceiver.scheduleCheck(target, RigBootReceiver.CHECK_MS) else RigBootReceiver.cancelChecks(target)
      val activity = appContext.currentActivity
      if (activity != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
        activity.runOnUiThread {
          activity.setShowWhenLocked(on)
          activity.setTurnScreenOn(on)
        }
      }
      true
    }

    // Swiping the app away ends it, and nothing would then watch for calls: rig mode opens it again.
    OnActivityDestroys {
      val target = context
      if (target != null && RigLauncher.isRigMode(target) && appContext.currentActivity?.isFinishing != false) {
        RigBootReceiver.scheduleCheck(target, REOPEN_DELAY_MS, force = true)
      }
    }

    AsyncFunction("canOpenFromBackgroundAsync") { context?.let { RigLauncher.canOpenFromBackground(it) } ?: false }

    AsyncFunction("wakeAndOpenAsync") { timeoutMs: Double ->
      val target = context ?: return@AsyncFunction false
      RigLauncher.wakeScreen(target, timeoutMs.toLong())
      RigLauncher.open(target)
    }

    AsyncFunction("releaseScreenAsync") {
      RigLauncher.releaseScreen()
      true
    }
  }

  private companion object {
    const val EVENT_RETURN = "onRigReturn"
    const val REOPEN_DELAY_MS = 3_000L
  }
}
