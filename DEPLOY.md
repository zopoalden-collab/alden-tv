# Guía de despliegue de Alden

El repositorio oficial está listo para desplegar en la nube con un solo comando o mediante Docker:
`https://github.com/zopoalden-collab/alden`

Antes de desplegar en cualquier plataforma, consigue tu clave gratuita de **TMDB** en
[themoviedb.org/settings/api](https://www.themoviedb.org/settings/api) (v3 API Key o Bearer Token v4).

> **Importante:** nunca subas tu `.env` al repositorio. Configura `TMDB_API_KEY` y `STREAM_SIGN_KEY` directamente en el panel de variables de entorno del proveedor.

---

## Opción 1 — Render (más fácil, con `render.yaml`)

1. Abre el enlace directo del Blueprint en Render:
   `https://render.com/deploy?repo=https://github.com/zopoalden-collab/alden`
2. Inicia sesión con GitHub y autoriza el acceso al repositorio **`zopoalden-collab/alden`**.
3. Render detectará [`render.yaml`](render.yaml), generará `STREAM_SIGN_KEY` automáticamente y te pedirá pegar:
   - `TMDB_API_KEY` *(obligatoria)*
   - `OPENSUBTITLES_API_KEY` *(opcional, puedes dejarla vacía)*
4. Haz clic en **Apply** / **Create Web Service**.
5. Espera a que termine el build del `Dockerfile` y abre tu URL pública `https://<tu-servicio>.onrender.com`.

Comprobación rápida: visita `https://<tu-servicio>.onrender.com/api/health` → debe responder `{"ok": true, ...}`.

---

## Opción 2 — Railway (con `railway.json`)

1. Entra a [railway.com](https://railway.com) → **New Project** → **Deploy from GitHub repo**.
2. Selecciona **`zopoalden-collab/alden`**.
3. Railway usará automáticamente [`railway.json`](railway.json) y [`Dockerfile`](Dockerfile).
4. En la pestaña **Variables**, agrega:
   - `TMDB_API_KEY=<tu_clave>`
   - `STREAM_SIGN_KEY=<64 caracteres hex>` (genera una con `openssl rand -hex 32`)
   - `ALDEN_TRUST_PROXY=1`
   - `ALDEN_PLUTO_ENABLED=1`
5. En **Settings → Networking**, pulsa **Generate Domain** para obtener tu URL HTTPS.

---

## Opción 3 — Fly.io (con `fly.toml`)

```bash
git clone https://github.com/zopoalden-collab/alden.git
cd alden
fly auth login
fly launch --copy-config --no-deploy   # elige un nombre único si alden-app está ocupado
fly secrets set \
  TMDB_API_KEY="tu_api_key" \
  STREAM_SIGN_KEY="$(openssl rand -hex 32)" \
  ALDEN_TRUST_PROXY=1
fly deploy
```

Para conservar `data/alden.db` (Mi lista e historial) entre reinicios, puedes montar un volumen en `/app/data`:

```bash
fly volumes create alden_data --size 1 --region iad
```

Y añadir en `fly.toml`:

```toml
[mounts]
  source = "alden_data"
  destination = "/app/data"
```

---

## Opción 4 — VPS Ubuntu propio (Docker Compose + Nginx + HTTPS)

Ideal para máxima velocidad, tráfico sin límites de plan gratuito y compatibilidad con proveedores de video que bloquean rangos de PaaS:

```bash
git clone https://github.com/zopoalden-collab/alden.git
cd alden
cp .env.example .env
nano .env
# Rellena:
#   TMDB_API_KEY=tu_clave
#   STREAM_SIGN_KEY=<salida de: openssl rand -hex 32>
#   ALDEN_TRUST_PROXY=1

docker compose up -d --build
```

Para exponerlo con tu dominio y HTTPS:

```bash
sudo cp deploy/nginx.conf.example /etc/nginx/sites-available/alden
# Edita server_name con tu dominio real
sudo ln -s /etc/nginx/sites-available/alden /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d tu-dominio.com
```

---

## Nota sobre almacenamiento y proveedores

- **Persistencia local:** en planes gratuitos efímeros (como Render Free), `data/alden.db` (Mi lista e historial) se reinicia cuando el contenedor se duerme o vuelve a desplegarse. En Docker Compose / VPS / volumen montado sí es permanente.
- **Proveedores externos:** algunos CDNs de video bloquean IPs de centros de datos (cloud). Si notas que algún proveedor falla en la nube pero funciona en tu red local, puedes configurar `PLAYBACK_PROXY_LIST` y `PLAYBACK_PROXY_HOSTS` en las variables de entorno (ver `.env.example`).
