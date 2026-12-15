package com.baymax.app

import android.graphics.Rect
import android.os.Build
import android.os.Bundle
import android.view.ViewTreeObserver
import android.view.WindowManager
import androidx.core.view.WindowCompat

import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate
import com.facebook.react.modules.core.DeviceEventManagerModule

import expo.modules.ReactActivityDelegateWrapper

class MainActivity : ReactActivity() {

  private var lastKeyboardVisible = false
  private var keyboardLayoutListener: ViewTreeObserver.OnGlobalLayoutListener? = null

  override fun onCreate(savedInstanceState: Bundle?) {
    setTheme(R.style.AppTheme)
    super.onCreate(null)

    window.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS)
    window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS)
    window.statusBarColor = android.graphics.Color.TRANSPARENT
    WindowCompat.setDecorFitsSystemWindows(window, true)

    // On API 36 with EDGE_TO_EDGE_ENFORCED, keyboard detection and content
    // adjustment must happen at the native level. ViewTreeObserver detects
    // the keyboard, pushes RN content up, and notifies JS for dock hiding.
    val contentView = findViewById<android.view.View>(android.R.id.content)
    val listener = ViewTreeObserver.OnGlobalLayoutListener {
      val r = Rect()
      contentView.getWindowVisibleDisplayFrame(r)
      val screenHeight = contentView.rootView.height
      val keypadHeight = screenHeight - r.bottom
      val isVisible = keypadHeight > screenHeight * 0.15

      if (isVisible) {
        contentView.setPadding(0, 0, 0, keypadHeight)
      } else {
        contentView.setPadding(0, 0, 0, 0)
      }

      // Notify JS about keyboard visibility changes (for dock hide/show)
      if (isVisible != lastKeyboardVisible) {
        lastKeyboardVisible = isVisible
        emitKeyboardVisible(isVisible)
      }
    }
    keyboardLayoutListener = listener
    contentView.viewTreeObserver.addOnGlobalLayoutListener(listener)
  }

  override fun onDestroy() {
    keyboardLayoutListener?.let { listener ->
      val contentView = findViewById<android.view.View>(android.R.id.content)
      if (contentView != null && contentView.viewTreeObserver.isAlive) {
        contentView.viewTreeObserver.removeOnGlobalLayoutListener(listener)
      }
    }
    keyboardLayoutListener = null
    super.onDestroy()
  }

  private fun emitKeyboardVisible(visible: Boolean) {
    try {
      val ctx = BaymaxAgentModule.reactCtx ?: return
      if (!ctx.hasActiveReactInstance()) return
      ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
        .emit("baymaxKeyboardVisible", visible)
    } catch (_: Exception) {}
  }

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  override fun getMainComponentName(): String = "main"

  /**
   * Returns the instance of the [ReactActivityDelegate]. We use [DefaultReactActivityDelegate]
   * which allows you to enable New Architecture with a single boolean flags [fabricEnabled]
   */
  override fun createReactActivityDelegate(): ReactActivityDelegate {
    return ReactActivityDelegateWrapper(
          this,
          BuildConfig.IS_NEW_ARCHITECTURE_ENABLED,
          object : DefaultReactActivityDelegate(
              this,
              mainComponentName,
              fabricEnabled
          ){})
  }

  /**
    * Align the back button behavior with Android S
    * where moving root activities to background instead of finishing activities.
    * @see <a href="https://developer.android.com/reference/android/app/Activity#onBackPressed()">onBackPressed</a>
    */
  override fun invokeDefaultOnBackPressed() {
      if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.R) {
          if (!moveTaskToBack(false)) {
              // For non-root activities, use the default implementation to finish them.
              super.invokeDefaultOnBackPressed()
          }
          return
      }

      // Use the default back button implementation on Android S
      // because it's doing more than [Activity.moveTaskToBack] in fact.
      super.invokeDefaultOnBackPressed()
  }
}
