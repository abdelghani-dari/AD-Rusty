# Keep Capacitor runtime & plugin annotations intact under R8 minification
-keep class com.getcapacitor.** { *; }
-keep class com.adrusty.companion.** { *; }
-keep class com.adrusty.companion.MainActivity$* { *; }
-keep class androidx.biometric.** { *; }
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-keepclassmembers class * {
    @com.getcapacitor.PluginMethod <methods>;
}
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }
-dontwarn com.getcapacitor.**
-dontwarn org.apache.cordova.**
-dontwarn androidx.biometric.**
