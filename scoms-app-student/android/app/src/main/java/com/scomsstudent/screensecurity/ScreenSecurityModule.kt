package com.scomsstudent.screensecurity

import android.view.WindowManager
import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider

/**
 * Blocks screenshots and screen recording (and hides the screen in the recent-apps list) while a sensitive screen
 * is open — login codes, temporary passwords, notes about children, fees. Counted, so two protected screens on
 * top of each other stay protected until the last one closes. JS: src/hooks/useSecureScreen.ts
 */
class ScreenSecurityModule(private val ctx: ReactApplicationContext) : ReactContextBaseJavaModule(ctx) {
  override fun getName() = NAME

  @ReactMethod
  fun enable() {
    UiThreadUtil.runOnUiThread {
      depth += 1
      ctx.currentActivity?.window?.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
    }
  }

  @ReactMethod
  fun disable() {
    UiThreadUtil.runOnUiThread {
      depth = maxOf(0, depth - 1)
      if (depth == 0) ctx.currentActivity?.window?.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
    }
  }

  companion object {
    const val NAME = "ScreenSecurity"
    private var depth = 0
  }
}

class ScreenSecurityPackage : BaseReactPackage() {
  override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? =
    if (name == ScreenSecurityModule.NAME) ScreenSecurityModule(reactContext) else null

  override fun getReactModuleInfoProvider() = ReactModuleInfoProvider {
    mapOf(ScreenSecurityModule.NAME to ReactModuleInfo(ScreenSecurityModule.NAME, ScreenSecurityModule::class.java.name, false, false, false, false))
  }
}
