import React from 'react';
import { useNavigate } from 'react-router-dom';

export default function TagChips({ tags = [], isLoading = false, currentTag = null }) {
  const navigate = useNavigate();

  if (isLoading && tags.length === 0) {
    return (
      <div className="w-full min-w-0 flex items-center gap-2.5 md:gap-3 overflow-x-auto scrollbar-none py-3 px-2 md:px-6">
        {[...Array(10)].map((_, i) => (
          <div
            key={i}
            className="h-9 w-24 rounded-full bg-background-secondary border border-border animate-pulse shrink-0"
          />
        ))}
      </div>
    );
  }

  if (tags.length === 0) return null;

  return (
    <div className="w-full min-w-0 flex items-center gap-2.5 md:gap-3 overflow-x-auto scrollbar-none py-3 px-2 md:px-6 snap-x snap-proximity">
      {tags.slice(0, 12).map((tag) => {
        const name = typeof tag === 'string' ? tag : tag.name;
        const isActive = currentTag?.toLowerCase() === name.toLowerCase();

        return (
          <button
            key={name}
            onClick={() => navigate(`/tag/${encodeURIComponent(name)}`)}
            className={`shrink-0 snap-start inline-flex items-center px-4 md:px-5 py-2 rounded-full border text-sm font-bold tracking-tight whitespace-nowrap capitalize transition-all duration-300 cursor-pointer
              ${
                isActive
                  ? 'bg-accent-primary border-accent-primary text-background-primary shadow-lg shadow-accent-primary/20'
                  : 'bg-background-secondary border-border text-text-secondary hover:text-text-primary hover:bg-background-hover hover:border-border-hover active:scale-95'
              }`}
          >
            {name}
          </button>
        );
      })}

      <button
        onClick={() => navigate('/tags')}
        className="shrink-0 snap-start inline-flex items-center px-4 py-2 text-sm font-black text-accent-primary hover:text-accent-hover hover:underline transition-colors whitespace-nowrap cursor-pointer"
      >
        Show all
      </button>
    </div>
  );
}