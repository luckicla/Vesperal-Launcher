# Vesperal Launcher para Android

Proyecto Gradle (Java, sin Kotlin ni Capacitor) que muestra la misma interfaz que el launcher de escritorio
(`launcher/renderer/`) dentro de un WebView. La parte nativa está en `app/src/main/java/.../NativeBridge.java`
(`window.VesperalAndroid`); el backend JS y el CSS móvil viven en `android/web/`.

## Compilar

Los assets y los iconos se generan, no se versionan:

    python3 android/tools/prepare_assets.py   # copia renderer, android/web, editor y games.json
    python3 android/tools/icons.py            # mipmaps desde launcher/assets-build/icon.png (Pillow)
    gradle -p android assembleRelease -PvName=1.3.1 -PvCode=10301

Con `-PksFile -PksPass -PkeyAlias -PkeyPass` se firma con tu keystore; sin ellos usa la clave debug.
El CI (`.github/workflows/launcher.yml`, job `android`) hace todo esto y publica `Vesperal-Launcher-Android.apk`.
