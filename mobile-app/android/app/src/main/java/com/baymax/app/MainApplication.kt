package com.baymax.app

import android.app.Application
import android.content.res.Configuration

import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.ReactNativeHost
import com.facebook.react.ReactPackage
import com.facebook.react.ReactHost
import com.facebook.react.common.ReleaseLevel
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint
import com.facebook.react.defaults.DefaultReactNativeHost

import expo.modules.ApplicationLifecycleDispatcher
import expo.modules.ReactNativeHostWrapper

import com.baymax.app.BaymaxAgentPackage
import com.baymax.app.config.ConfigBridgePackage
import com.baymax.app.config.ConfigMigrator
import com.baymax.app.memory.MemoryBridgePackage
import com.baymax.app.memory.MemoryConsolidationWorker
import com.baymax.app.proactive.NotificationChannels
import com.baymax.app.proactive.BaymaxProactivePackage
import com.baymax.app.swarm.BaymaxSwarmPackage
import com.baymax.app.channels.BaymaxChannelsPackage

class MainApplication : Application(), ReactApplication {

  override val reactNativeHost: ReactNativeHost = ReactNativeHostWrapper(
      this,
      object : DefaultReactNativeHost(this) {
        override fun getPackages(): List<ReactPackage> =
            PackageList(this).packages.apply {
              add(AndroidAgentToolsPackage())
              add(BaymaxAgentPackage())
              add(ModelDownloaderPackage())
              add(LocalLlmServerPackage())
              add(ConfigBridgePackage())
              add(MemoryBridgePackage())
              add(BaymaxSwarmPackage())
              add(BaymaxProactivePackage())
              add(BaymaxChannelsPackage())
              add(com.baymax.app.voice.AndroidSTTPackage())
              add(com.baymax.app.auth.BaymaxOAuthPackage())
              add(com.baymax.app.security.DevicePairingPackage())
            }

          override fun getJSMainModuleName(): String = ".expo/.virtual-metro-entry"

          override fun getUseDeveloperSupport(): Boolean = BuildConfig.DEBUG

          override val isNewArchEnabled: Boolean = BuildConfig.IS_NEW_ARCHITECTURE_ENABLED
      }
  )

  override val reactHost: ReactHost
    get() = ReactNativeHostWrapper.createReactHost(applicationContext, reactNativeHost)

  override fun onCreate() {
    super.onCreate()
    DefaultNewArchitectureEntryPoint.releaseLevel = try {
      ReleaseLevel.valueOf(BuildConfig.REACT_NATIVE_RELEASE_LEVEL.uppercase())
    } catch (e: IllegalArgumentException) {
      ReleaseLevel.STABLE
    }
    com.baymax.app.providers.ProviderFactory.appContext = applicationContext
    ConfigMigrator.migrateIfNeeded(this)
    NotificationChannels.createAll(this)
    MemoryConsolidationWorker.schedule(this)
    loadReactNative(this)
    ApplicationLifecycleDispatcher.onApplicationCreate(this)
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    ApplicationLifecycleDispatcher.onConfigurationChanged(this, newConfig)
  }
}
