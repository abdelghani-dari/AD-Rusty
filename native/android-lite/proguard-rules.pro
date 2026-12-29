# Keep AD Lite WebView JavascriptInterface bridge & native classes intact under R8
-keepattributes JavascriptInterface
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class com.adrusty.lite.** { *; }
-keepclassmembers class com.adrusty.lite.** { *; }
