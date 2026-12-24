# Add project specific ProGuard rules here.
# You can control the set of applied configuration files using the
# proguardFiles setting in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# If your project uses WebView with JS, uncomment the following
# and specify the fully qualified class name to the JavaScript interface
# class:
#-keepclassmembers class fqcn.of.javascript.interface.for.webview {
#   public *;
#}

# Uncomment this to preserve the line number information for
# debugging stack traces.
#-keepattributes SourceFile,LineNumberTable

# If you keep the line number information, uncomment this to
# hide the original source file name.
#-renamesourcefileattribute SourceFile

# --- Shine Shop ---
# Line numbers in the stacks of Play and Sentry (the mapping gives the names back).
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod,Exceptions

# The bridge of Capacitor calls the plugins and their methods by name.
-keep class com.getcapacitor.** { *; }
-keep class com.capacitorjs.plugins.** { *; }
-keep class com.getcapacitor.community.admob.** { *; }
-keep class com.revenuecat.purchases.capacitor.** { *; }
-keep class io.capawesome.capacitorjs.plugins.** { *; }
-keep class io.sentry.capacitor.** { *; }
-keep class com.severgames.shineshop.** { *; }
# The Amazon module is left out (app/build.gradle).
-dontwarn com.revenuecat.purchases.amazon.**
-dontwarn com.amazon.**
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
