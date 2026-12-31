# Avisos de terceros y licencias

## Alden (código propio)

Los siguientes componentes fueron escritos desde cero específicamente para **Alden** con una identidad visual, servidor y arquitectura propios:

- `alden_server.py` y `alden/` (servidor HTTP, cliente TMDB, persistencia SQLite y agregador de TV)
- `src/`, `index.html`, `public/alden-mark.svg`, `vite.config.js`, `package.json` (interfaz web original de Alden en React 19 + Vite)
- `Dockerfile`, `docker-compose.yml`, `start.sh`, `.env.example`, `README.md`

## Componentes de código abierto reutilizados (MIT)

Las carpetas `streams/` y `tools/stream_scraper/` provienen del repositorio público [`Kinoraaa/Kinora`](https://github.com/Kinoraaa/Kinora), cuya licencia dividida publica explícitamente **únicamente** `streams/` y `tools/stream_scraper/` bajo la licencia **MIT**:

- `streams/LICENSE` — copia íntegra de la licencia MIT y aviso de copyright original (`Copyright (c) 2026 Kinora`)
- `tools/stream_scraper/LICENSE` — copia íntegra de la licencia MIT y aviso de copyright original (`Copyright (c) 2026 Kinora`)

Los archivos propietarios de `Kinoraaa/Kinora` (`src/`, `server.py`, `index.html`, `public/`, `auth/`, `web/`, `worker/`, `scripts/`, `deploy/`, `tests/`, `data/`, `desktop/`, `engine/`, `tv/`, nombre, logo y diseño visual) **no** están incluidos ni fueron copiados en Alden.

```text
MIT License

Copyright (c) 2026 Kinora

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
