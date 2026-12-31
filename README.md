<p align="center">
  <img src="public/alden-mark.svg" alt="Alden TV" width="76" />
</p>

<h1 align="center">Alden TV</h1>

<p align="center">
  Edición <strong>Smart TV / Android TV</strong> de Alden con interfaz 10-foot optimizada para control remoto (D-pad).<br />
  Derivado del proyecto original <code>zopoalden-collab/alden</code> (el repositorio original permanece intacto).
</p>

---

## Qué incluye Alden TV

- **Interfaz 10-foot nativa para TV** (`src/styles/tv.css`):
  - **Riel lateral izquierdo colapsable** (`src/components/TvSidebar.jsx`) con iconos grandes, etiquetas expandibles al enfocar, indicador activo e insignia **Alden TV**.
  - **Barra superior minimalista TV** (`src/components/TvTopBar.jsx`) con reloj en vivo y atajos de control remoto (`←→↑↓ Mover`, `OK Elegir`, `Atrás Volver`).
  - **Hero cinematográfico 16:9** con botones grandes (**Reproducir**, **Detalles**, **TV en vivo**) y puntos de carrusel.
  - **Búsqueda con teclado en pantalla D-pad** (`src/components/TvSearchView.jsx`) — letras A–Z, Ñ, números, espacio, borrar, limpiar y búsquedas rápidas para escribir cómodamente con el control remoto.
  - **TV en vivo con numeración de canales (`CH 01`, `CH 02`...)** y **zapping directo** con `CH+` / `CH−`, `Re Pág` / `Av Pág` o botones en el reproductor.
  - **Navegación espacial mejorada** (`src/lib/tvNav.js`) con transición fluida entre el riel lateral y el catálogo, anillos de foco de alto contraste y rendimiento optimizado para TV Box (sin desenfoques `backdrop-filter` pesados).
- **App Android TV dedicada (`android/`)**:
  - `applicationId`: `com.aldentv.app` (se instala en paralelo junto a la app original **Alden** sin sobrescribirla).
  - Orientación horizontal (`sensorLandscape`) y modo TV siempre activo.
  - Intro animada **ALDEN TV**, soporte de `KEYCODE_CHANNEL_UP` / `KEYCODE_CHANNEL_DOWN` y teclas multimedia del control remoto.
  - Workflow de GitHub Actions (`.github/workflows/android-apk.yml`) que genera `Alden-TV-<tag>-android-tv.apk`.
- **Backend y motor de streams compatibles**:
  - Mantiene intacto el servidor Python (`alden_server.py`), la integración con TMDB, la biblioteca SQLite, TV en vivo y `streams/` bajo licencia MIT.

## Ejecución local

```bash
# 1. Instalar dependencias Python
python3 -m pip install -r requirements.txt

# 2. Instalar dependencias frontend
npm install

# 3. Configurar .env con tu TMDB_API_KEY
cp .env.example .env

# 4. Compilar y arrancar
npm run check
./start.sh
```

También puedes correr backend y frontend por separado:

```bash
python3 alden_server.py
npm run dev
```

## Compilar APK Android TV

Sube un tag `v*` o ejecuta manualmente el workflow **Build Android APK** en GitHub Actions para generar y publicar `Alden-TV-<tag>-android-tv.apk`.

## Atribución y licencia

- Basado en `zopoalden-collab/alden` (sin modificar el repositorio original).
- Las carpetas `streams/` y `tools/stream_scraper/` conservan su licencia **MIT** original (ver `THIRD_PARTY_NOTICES.md`).
- Este producto utiliza la API de TMDB, pero no está avalado ni certificado por TMDB.
