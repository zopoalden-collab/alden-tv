# Alden App — Android (Celular y TV)

Un solo APK universal compatible con **celulares/tablets Android** y **Android TV / Google TV / Fire TV**.

- **URL por defecto:** `https://alden-dyar.onrender.com` (configurable desde *Ajustes → Cambiar servidor* o la pantalla de inicio/error).
- **Celulares:** diseño adaptado con safe-area, rotación horizontal automática al reproducir en pantalla completa, pantalla activa durante la reproducción y soporte PWA.
- **Android TV / Fire TV:** banner propio en el lanzador (`LEANBACK_LAUNCHER`), navegación espacial con control remoto (D-pad), anillos de foco ámbar, teclas multimedia (play/pausa/adelantar/atrasar) y botón Atrás inteligente.
- **Actualizaciones instantáneas:** la app carga la interfaz directamente desde Render; cada cambio web que publiques se refleja automáticamente sin reinstalar el APK.

## Instalar

1. Descarga el archivo `Alden-v1.0.0-android-tv.apk` desde [GitHub Releases](https://github.com/zopoalden-collab/alden/releases/latest).
2. **En celular Android:** ábrelo y permite instalar desde fuentes desconocidas para tu navegador/gestor de archivos.
3. **En Android TV / Google TV / Fire TV:** usa la app **Downloader** (o **Send Files to TV**) con el enlace de descarga del Release.

## Compilar localmente

Requisitos: **JDK 17/21**, **Gradle 8.8** y **Android SDK (API 35)**.

```bash
cd android
gradle assembleRelease
```

El APK se genera en `android/app/build/outputs/apk/release/app-release.apk`.

Para firmar con tu propia clave de lanzamiento, crea `android/keystore.properties` (ignorado por Git):

```properties
storeFile=/ruta/a/alden-release.jks
storePassword=tu_password
keyAlias=alden
keyPassword=tu_password
```
