# Copyright (C) 2026 Xmemos Contributors
# SPDX-License-Identifier: AGPL-3.0-or-later
# Keep Xmemos Android Tauri plugin classes, @Command/@InvokeArg methods, and AppWidgetProvider intact under R8.

-keep class app.tauri.** { *; }
-keep class org.xmemos.storage.XmemosStoragePlugin { *; }
-keep class org.xmemos.storage.XmemosStoragePlugin$** { *; }
-keep class org.xmemos.storage.XmemosEarlyStartupProvider { *; }
-keep class org.xmemos.storage.XmemosMemoWidgetProvider { *; }
-keep class org.xmemos.storage.XmemosMemoWidgetProvider$** { *; }
-keep @app.tauri.annotation.InvokeArg class org.xmemos.** { *; }
-keep @app.tauri.annotation.TauriPlugin class org.xmemos.** { *; }
-keepattributes *Annotation*, Signature, InnerClasses, EnclosingMethod
-keepclassmembers class * {
    @app.tauri.annotation.Command <methods>;
}
-dontwarn java.beans.ConstructorProperties
-dontwarn java.beans.Transient
-dontwarn java.beans.**
-dontwarn javax.xml.**
-dontwarn org.w3c.dom.bootstrap.DOMImplementationRegistry
