# Keep Capacitor runtime & plugin annotations intact under R8 minification
-keep class com.getcapacitor.** { *; }
-keep class com.adrusty.companion.** { *; }
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-keepclassmembers class * {
    @com.getcapacitor.PluginMethod <methods>;
}
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }
-dontwarn com.getcapacitor.**
-dontwarn org.apache.cordova.**
