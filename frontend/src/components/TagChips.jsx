import React from 'react';
import { useNavigate } from 'react-router-dom';

const getVisibilityClass = (index) => {
  if (index < 5) return 'inline-flex';
  if (index < 7) return 'hidden sm:inline-flex';
  if (index < 10) return 'hidden lg:inline-flex';
  if (index < 12) return 'hidden xl:inline-flex';
  return 'hidden';
};

export default function TagChips({ tags = [], isLoading = false, currentTag = null }) {
  const navigate = useNavigate();

  if (isLoading && tags.length === 0) {
    return (
      <div className="flex items-center gap-3 overflow-x-auto scrollbar-none py-3 px-6">
        {[...Array(10)].map((_, i) => (
          <div
            key={i}
            className={`${getVisibilityClass(i)} h-9 w-24 rounded-full bg-background-secondary border border-border animate-pulse shrink-0`}
          />
        ))}
      </div>
    );
  }

  if (tags.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-2.5 md:gap-3 py-3 px-2 md:px-6">
      {tags.slice(0, 12).map((tag, index) => {
        const name = typeof tag === 'string' ? tag : tag.name;
        const isActive = currentTag?.toLowerCase() === name.toLowerCase();

        return (
          <button
            key={name}
            onClick={() => navigate(`/tag/${encodeURIComponent(name)}`)}
            className={`${getVisibilityClass(index)} items-center px-4 md:px-5 py-2 rounded-full border text-sm font-bold tracking-tight whitespace-nowrap capitalize transition-all duration-300 cursor-pointer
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
        className="inline-flex items-center px-4 py-2 text-sm font-black text-accent-primary hover:text-accent-hover hover:underline transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        Show all
      </button>
    </div>
  );
}