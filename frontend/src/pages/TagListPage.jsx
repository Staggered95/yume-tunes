import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../api/axios';

const CATEGORY_ACCENTS = [
  'border-l-rose-500',
  'border-l-purple-500',
  'border-l-amber-500',
  'border-l-emerald-500',
  'border-l-blue-500',
  'border-l-cyan-500',
  'border-l-pink-500',
  'border-l-indigo-500',
];

const getCategoryAccent = (category = '') => {
  let hash = 0;
  for (let i = 0; i < category.length; i++) {
    hash = category.charCodeAt(i) + ((hash << 5) - hash);
  }
  return CATEGORY_ACCENTS[Math.abs(hash) % CATEGORY_ACCENTS.length];
};

const TagListPage = () => {
  const [tags, setTags] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [search, setSearch] = useState('');
  const navigate = useNavigate();

  useEffect(() => {
    const fetchTags = async () => {
      setIsLoading(true);
      try {
        const { data } = await api.get('/tags');
        if (data.success) setTags(data.data || []);
      } catch (err) {
        console.error('Error fetching tags:', err);
      } finally {
        setIsLoading(false);
      }
    };
    fetchTags();
  }, []);

  const categories = useMemo(() => {
    const unique = [...new Set(tags.map((t) => t.category).filter(Boolean))];
    return unique.sort();
  }, [tags]);

  const filteredTags = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tags.filter((t) => {
      const matchesCategory = selectedCategory === 'all' || t.category === selectedCategory;
      const matchesSearch = !q || t.name.toLowerCase().includes(q) || t.category?.toLowerCase().includes(q);
      return matchesCategory && matchesSearch;
    });
  }, [tags, selectedCategory, search]);

  const groupedTags = useMemo(() => {
    return filteredTags.reduce((acc, tag) => {
      const key = tag.category || 'Other';
      if (!acc[key]) acc[key] = [];
      acc[key].push(tag);
      return acc;
    }, {});
  }, [filteredTags]);

  return (
    <div className="p-6 md:p-12 pt-24 pb-32 min-h-screen animate-fade-in">
      <header className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-10">
        <div>
          <h1 className="text-4xl md:text-5xl font-black tracking-tighter uppercase italic text-text-primary">
            Explore Tags
          </h1>
          <p className="text-text-muted mt-1 text-sm font-bold uppercase tracking-widest">
            {tags.length} Tags across {categories.length} Categories
          </p>
        </div>

        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter tags..."
          className="w-full md:w-72 px-4 py-2.5 rounded-xl bg-background-secondary border border-border text-sm text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent-primary transition-colors"
        />
      </header>

      {/* Category Tabs */}
      {categories.length > 1 && (
        <div className="flex items-center gap-2 overflow-x-auto scrollbar-none pb-2 mb-10">
          {['all', ...categories].map((cat) => {
            const isActive = selectedCategory === cat;
            return (
              <button
                key={cat}
                onClick={() => setSelectedCategory(cat)}
                className={`px-4 py-2 rounded-full text-xs font-black uppercase tracking-wider whitespace-nowrap border transition-all cursor-pointer ${
                  isActive
                    ? 'bg-accent-primary text-background-primary border-accent-primary'
                    : 'bg-background-secondary text-text-secondary border-border hover:text-text-primary hover:border-border-hover'
                }`}
              >
                {cat === 'all' ? `All (${tags.length})` : cat}
              </button>
            );
          })}
        </div>
      )}

      {isLoading ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
          {[...Array(15)].map((_, i) => (
            <div key={i} className="h-20 rounded-2xl bg-background-secondary border border-border animate-pulse" />
          ))}
        </div>
      ) : filteredTags.length === 0 ? (
        <div className="text-center py-20 text-text-muted italic">
          No tags match &ldquo;{search}&rdquo;.
        </div>
      ) : (
        <div className="space-y-12">
          {Object.entries(groupedTags).map(([category, items]) => (
            <section key={category}>
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-xs font-black uppercase tracking-[0.2em] text-text-muted">
                  {category}
                </h2>
                <span className="text-xs font-bold text-text-muted/70">
                  {items.length} {items.length === 1 ? 'tag' : 'tags'}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5">
                {items.map((tag) => (
                  <button
                    key={tag.id}
                    onClick={() => navigate(`/tag/${encodeURIComponent(tag.name)}`)}
                    className={`group text-left p-4 rounded-2xl bg-background-secondary hover:bg-background-hover border border-border hover:border-accent-primary/40 border-l-4 ${getCategoryAccent(category)} transition-all duration-200 active:scale-[0.98] cursor-pointer`}
                  >
                    <div className="font-black text-base text-text-primary group-hover:text-accent-primary transition-colors capitalize truncate">
                      {tag.name}
                    </div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-text-muted mt-1">
                      {tag.track_count} {tag.track_count === 1 ? 'Track' : 'Tracks'}
                    </div>
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
};

export default TagListPage;