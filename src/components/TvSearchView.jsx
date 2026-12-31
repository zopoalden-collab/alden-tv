import React from 'react';
import { Delete, Search, Space, Trash2, X } from 'lucide-react';
import PosterCard from './PosterCard.jsx';

const KEY_ROWS = [
  ['A', 'B', 'C', 'D', 'E', 'F'],
  ['G', 'H', 'I', 'J', 'K', 'L'],
  ['M', 'N', 'Ñ', 'O', 'P', 'Q'],
  ['R', 'S', 'T', 'U', 'V', 'W'],
  ['X', 'Y', 'Z', '0', '1', '2'],
  ['3', '4', '5', '6', '7', '8'],
  ['9'],
];

const QUICK_TERMS = ['Acción', 'Terror', 'Anime', 'Marvel', 'Comedia', 'Drama'];

export default function TvSearchView({
  searchInputRef,
  searchQuery,
  setSearchQuery,
  searching,
  searchResults,
  suggestedItems,
  onOpenTitle,
}) {
  const appendChar = (ch) => {
    setSearchQuery((prev) => `${prev}${ch}`);
  };

  const handleBackspace = () => {
    setSearchQuery((prev) => prev.slice(0, -1));
  };

  const handleClear = () => {
    setSearchQuery('');
  };

  return (
    <div className="tv-search-layout">
      <section className="tv-search-left" aria-label="Teclado de búsqueda para TV">
        <div className="tv-search-input-wrap" role="search">
          <Search size={22} className="tv-search-input-icon" aria-hidden="true" />
          <input
            ref={searchInputRef}
            id="alden-search-input"
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && searchQuery) {
                setSearchQuery('');
                return;
              }
              if (e.key === 'ArrowDown') {
                const keyA = document.querySelector('.tv-kb-key[data-key="A"]');
                if (keyA) {
                  e.preventDefault();
                  keyA.focus({ preventScroll: true });
                }
              }
            }}
            placeholder="Escribe o usa el teclado..."
            aria-label="Buscar películas, series, anime o dramas"
          />
          {searchQuery && (
            <button
              type="button"
              className="tv-search-clear-icon"
              onClick={handleClear}
              aria-label="Limpiar búsqueda"
            >
              <X size={18} />
            </button>
          )}
        </div>

        <div className="tv-kb" role="group" aria-label="Teclado en pantalla">
          {KEY_ROWS.map((row, rIdx) => (
            <div key={rIdx} className="tv-kb-row">
              {row.map((ch) => (
                <button
                  key={ch}
                  type="button"
                  data-key={ch}
                  className="tv-kb-key"
                  onClick={() => appendChar(ch)}
                >
                  {ch}
                </button>
              ))}
              {rIdx === KEY_ROWS.length - 1 && (
                <>
                  <button
                    type="button"
                    className="tv-kb-key is-action is-space"
                    onClick={() => appendChar(' ')}
                    aria-label="Espacio"
                  >
                    <Space size={18} />
                    <span>Espacio</span>
                  </button>
                  <button
                    type="button"
                    className="tv-kb-key is-action"
                    onClick={handleBackspace}
                    aria-label="Borrar carácter"
                  >
                    <Delete size={18} />
                  </button>
                  <button
                    type="button"
                    className="tv-kb-key is-action is-danger"
                    onClick={handleClear}
                    aria-label="Limpiar todo"
                  >
                    <Trash2 size={18} />
                  </button>
                </>
              )}
            </div>
          ))}
        </div>

        <div className="tv-search-quick">
          <span className="tv-search-quick-label">Búsquedas rápidas</span>
          <div className="tv-search-quick-chips">
            {QUICK_TERMS.map((term) => (
              <button
                key={term}
                type="button"
                className="chip tv-quick-chip"
                onClick={() => setSearchQuery(term)}
              >
                {term}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="tv-search-right" aria-label="Resultados de búsqueda">
        {searchQuery.trim() ? (
          <>
            <div className="tv-search-results-head">
              <h1 className="page-title">Resultados para “{searchQuery.trim()}”</h1>
              <p className="page-subtitle">
                {searching
                  ? 'Buscando en el catálogo…'
                  : `${searchResults.length} títulos encontrados`}
              </p>
            </div>
            {searching ? (
              <div className="tv-loading-box">
                <div className="spinner" />
              </div>
            ) : searchResults.length === 0 ? (
              <div className="empty-state">
                No encontramos coincidencias para esa búsqueda.
              </div>
            ) : (
              <div className="poster-grid tv-search-grid">
                {searchResults.map((item) => (
                  <PosterCard
                    key={`${item.media}-${item.id}`}
                    item={item}
                    onOpen={onOpenTitle}
                  />
                ))}
              </div>
            )}
          </>
        ) : (
          <>
            <div className="tv-search-results-head">
              <h1 className="page-title">Tendencias ahora</h1>
              <p className="page-subtitle">
                Usa el teclado del lado izquierdo o escribe con tu control.
              </p>
            </div>
            {suggestedItems.length === 0 ? (
              <div className="empty-state">
                Empieza a escribir para buscar películas, series o anime.
              </div>
            ) : (
              <div className="poster-grid tv-search-grid">
                {suggestedItems.map((item) => (
                  <PosterCard
                    key={`sug-${item.media}-${item.id}`}
                    item={item}
                    onOpen={onOpenTitle}
                  />
                ))}
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}

