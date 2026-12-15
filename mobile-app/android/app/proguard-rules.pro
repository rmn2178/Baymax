# Baymax Android Release ProGuard / R8 Hardening Rules

# React Native & Reanimated bridges
-keep class com.swmansion.reanimated.** { *; }
-keep class com.facebook.react.turbomodule.** { *; }
-keep class com.baymax.app.**Module { *; }
-keep class com.baymax.app.**Package { *; }

# Strip verbose, debug, and info Android logs from release builds to prevent runtime data leakage
-assumenosideeffects class android.util.Log {
    public static boolean isLoggable(java.lang.String, int);
    public static int v(...);
    public static int d(...);
    public static int i(...);
}
