import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import api from '../../api/axios';
import { useToast } from '../../context/ToastContext';
import { getMediaUrl } from '../../utils/media';
import ConfirmDialog from '../../minicomps/ConfirmDialog';

const THEME_TYPES = ['OP', 'ED', 'OST', 'INSERT'];

const slugify = (text = '') =>
    String(text)
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');

const emptyForm = {
    title: '',
    slug: '',
    subtitle: '',
    description: '',
    collection_type: 'dynamic',
    cover_path: '',
    tags: [],
    theme_types: [],
    match_mode: 'any',
};

const CollectionManager = () => {
    const { addToast } = useToast();

    const [collections, setCollections] = useState([]);
    const [allTags, setAllTags] = useState([]);
    const [isLoading, setIsLoading] = useState(true);
    const [isSubmitting, setIsSubmitting] = useState(false);

    // Modal & form state
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [editingId, setEditingId] = useState(null);
    const [slugTouched, setSlugTouched] = useState(false);
    const [form, setForm] = useState(emptyForm);
    const [coverFile, setCoverFile] = useState(null);
    const [coverPreview, setCoverPreview] = useState(null);
    const coverInputRef = useRef(null);

    // Tag filter inside modal
    const [tagSearch, setTagSearch] = useState('');

    // Curated songs state
    const [curatedSongs, setCuratedSongs] = useState([]);
    const [songQuery, setSongQuery] = useState('');
    const [songResults, setSongResults] = useState([]);
    const [isSearchingSongs, setIsSearchingSongs] = useState(false);

    // Delete confirm state
    const [deleteModal, setDeleteModal] = useState({ isOpen: false, id: null, title: '' });

    useEffect(() => {
        fetchCollections();
        fetchTags();
    }, []);

    const fetchCollections = async () => {
        setIsLoading(true);
        try {
            const { data } = await api.get('/admin/collections');
            if (data.success) setCollections(data.data || []);
        } catch {
            addToast('Failed to fetch collections', 'error');
        } finally {
            setIsLoading(false);
        }
    };

    const fetchTags = async () => {
        try {
            const { data } = await api.get('/tags');
            if (data.success) setAllTags(data.data || []);
        } catch {
            // non-blocking
        }
    };

    // Debounced song search for curated mode
    useEffect(() => {
        if (!isModalOpen || form.collection_type !== 'curated') return;
        const trimmed = songQuery.trim();
        if (trimmed.length < 2) {
            setSongResults([]);
            return;
        }

        const timer = setTimeout(async () => {
            setIsSearchingSongs(true);
            try {
                const { data } = await api.get('/songs/search', {
                    params: { q: trimmed, slim: true, limit: 10 },
                });
                if (data.success) setSongResults(data.data || []);
            } catch {
                // ignore
            } finally {
                setIsSearchingSongs(false);
            }
        }, 300);

        return () => clearTimeout(timer);
    }, [songQuery, isModalOpen, form.collection_type]);

    useEffect(() => {
        if (!isModalOpen) return;
        const prevOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        return () => {
            document.body.style.overflow = prevOverflow;
        };
    }, [isModalOpen]);

    const openCreateModal = () => {
        setEditingId(null);
        setSlugTouched(false);
        setForm(emptyForm);
        setCuratedSongs([]);
        setCoverFile(null);
        setCoverPreview(null);
        setTagSearch('');
        setSongQuery('');
        setSongResults([]);
        setIsModalOpen(true);
    };

    const openEditModal = async (col) => {
        setEditingId(col.id);
        setSlugTouched(true);
        setCoverFile(null);
        setCoverPreview(col.cover_path ? getMediaUrl(col.cover_path) : null);
        setTagSearch('');
        setSongQuery('');
        setSongResults([]);

        const rules = col.filter_rules || {};
        setForm({
            title: col.title || '',
            slug: col.slug || '',
            subtitle: col.subtitle || '',
            description: col.description || '',
            collection_type: col.collection_type || 'dynamic',
            cover_path: col.cover_path || '',
            tags: Array.isArray(rules.tags) ? rules.tags : [],
            theme_types: Array.isArray(rules.theme_types) ? rules.theme_types : [],
            match_mode: rules.match_mode === 'all' ? 'all' : 'any',
        });

        setCuratedSongs([]);
        setIsModalOpen(true);

        if (col.collection_type === 'curated') {
            try {
                const { data } = await api.get(`/admin/collections/${col.id}`);
                if (data.success && Array.isArray(data.data?.songs)) {
                    setCuratedSongs(data.data.songs);
                }
            } catch {
                addToast('Failed to load curated songs', 'error');
            }
        }
    };

    const handleTitleChange = (value) => {
        setForm((prev) => ({
            ...prev,
            title: value,
            slug: slugTouched ? prev.slug : slugify(value),
        }));
    };

    const handleCoverChange = (e) => {
        const file = e.target.files?.[0];
        if (file && file.type.startsWith('image/')) {
            setCoverFile(file);
            setCoverPreview(URL.createObjectURL(file));
        }
    };

    const toggleTag = (tagName) => {
        const lower = tagName.toLowerCase();
        setForm((prev) => ({
            ...prev,
            tags: prev.tags.includes(lower)
                ? prev.tags.filter((t) => t !== lower)
                : [...prev.tags, lower],
        }));
    };

    const toggleThemeType = (type) => {
        setForm((prev) => ({
            ...prev,
            theme_types: prev.theme_types.includes(type)
                ? prev.theme_types.filter((t) => t !== type)
                : [...prev.theme_types, type],
        }));
    };

    const addCuratedSong = (song) => {
        if (curatedSongs.some((s) => s.id === song.id)) return;
        setCuratedSongs((prev) => [...prev, song]);
    };

    const removeCuratedSong = (songId) => {
        setCuratedSongs((prev) => prev.filter((s) => s.id !== songId));
    };

    const moveCuratedSong = (index, direction) => {
        const target = index + direction;
        if (target < 0 || target >= curatedSongs.length) return;
        setCuratedSongs((prev) => {
            const copy = [...prev];
            [copy[index], copy[target]] = [copy[target], copy[index]];
            return copy;
        });
    };

    const handleSave = async (e) => {
        e.preventDefault();
        if (!form.title.trim() || !form.slug.trim()) {
            return addToast('Title and slug are required', 'error');
        }

        setIsSubmitting(true);
        const formData = new FormData();
        formData.append('title', form.title.trim());
        formData.append('slug', slugify(form.slug));
        formData.append('subtitle', form.subtitle.trim());
        formData.append('description', form.description.trim());
        formData.append('collection_type', form.collection_type);

        if (coverFile) {
            formData.append('cover_image', coverFile);
        } else {
            formData.append('cover_path', form.cover_path || '');
        }

        if (form.collection_type === 'dynamic') {
            formData.append(
                'filter_rules',
                JSON.stringify({
                    tags: form.tags,
                    theme_types: form.theme_types,
                    match_mode: form.match_mode,
                })
            );
        } else {
            formData.append('song_ids', JSON.stringify(curatedSongs.map((s) => s.id)));
        }

        try {
            const { data } = await api({
                method: editingId ? 'PUT' : 'POST',
                url: editingId ? `/admin/collections/${editingId}` : '/admin/collections',
                data: formData,
            });

            if (data.success) {
                addToast(editingId ? 'Collection updated!' : 'Collection created!', 'success');
                setIsModalOpen(false);
                fetchCollections();
            } else {
                addToast(data.message || 'Save failed', 'error');
            }
        } catch (err) {
            addToast(err.response?.data?.message || 'Network error', 'error');
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleToggle = async (id) => {
        try {
            await api.put(`/admin/collections/${id}/toggle`);
            setCollections((prev) =>
                prev.map((c) => (c.id === id ? { ...c, is_active: !c.is_active } : c))
            );
        } catch {
            addToast('Failed to toggle collection', 'error');
        }
    };

    const executeDelete = async () => {
        if (!deleteModal.id) return;
        try {
            await api.delete(`/admin/collections/${deleteModal.id}`);
            setCollections((prev) => prev.filter((c) => c.id !== deleteModal.id));
            addToast('Collection deleted', 'success');
        } catch (err) {
            addToast(err.response?.data?.message || 'Failed to delete collection', 'error');
        } finally {
            setDeleteModal({ isOpen: false, id: null, title: '' });
        }
    };

    const filteredTags = allTags.filter((t) =>
        (t.name || '').toLowerCase().includes(tagSearch.trim().toLowerCase())
    );

    return (
        <div className="space-y-6 animate-fade-in">
            <div className="flex justify-end">
                <button
                    onClick={openCreateModal}
                    className="bg-background-secondary hover:bg-background-hover border border-border hover:border-border-hover text-text-primary px-4 py-2 rounded-lg text-sm font-bold transition-all"
                >
                    + New Collection
                </button>
            </div>

            {isLoading ? (
                <div className="p-8 text-center text-text-muted">Loading collections...</div>
            ) : collections.length === 0 ? (
                <div className="p-12 text-center bg-background-secondary border border-border rounded-2xl text-text-muted text-sm">
                    No collections yet. Create one to link from your Hero Banners.
                </div>
            ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    {collections.map((c) => {
                        const rules = c.filter_rules || {};
                        const ruleTags = Array.isArray(rules.tags) ? rules.tags : [];

                        return (
                            <div
                                key={c.id}
                                className="bg-background-secondary border border-border hover:border-border-hover rounded-2xl overflow-hidden flex flex-col transition-all"
                            >
                                <div className="h-36 relative overflow-hidden bg-background-primary">
                                    {c.cover_path ? (
                                        <img
                                            src={getMediaUrl(c.cover_path)}
                                            alt={c.title}
                                            className={`w-full h-full object-cover transition-all ${!c.is_active ? 'opacity-30 grayscale' : ''}`}
                                        />
                                    ) : (
                                        <div className="w-full h-full bg-gradient-to-br from-accent-primary/20 via-background-secondary to-background-primary flex items-center justify-center text-xs text-text-muted uppercase tracking-widest font-bold">
                                            Uses First Track Cover
                                        </div>
                                    )}

                                    <div className="absolute top-3 left-3 flex items-center gap-2">
                                        <button
                                            onClick={() => handleToggle(c.id)}
                                            className={`px-3 py-1 rounded-full text-xs font-bold backdrop-blur-md transition-colors ${
                                                c.is_active
                                                    ? 'bg-success/80 text-background-primary hover:bg-success'
                                                    : 'bg-error/80 text-background-primary hover:bg-error'
                                            }`}
                                        >
                                            {c.is_active ? 'Active' : 'Hidden'}
                                        </button>
                                        <span className="px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-background-primary/80 text-text-primary border border-border backdrop-blur-md">
                                            {c.collection_type}
                                        </span>
                                    </div>
                                </div>

                                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                                    <div>
                                        <h4 className="font-bold text-text-primary text-base">{c.title}</h4>
                                        {c.subtitle && (
                                            <p className="text-xs text-text-secondary mt-0.5">{c.subtitle}</p>
                                        )}
                                        <div className="flex items-center gap-2 mt-2">
                                            <code className="text-[11px] text-accent-primary bg-background-primary px-2 py-0.5 rounded border border-border">
                                                /collection/{c.slug}
                                            </code>
                                            <Link
                                                to={`/collection/${c.slug}`}
                                                target="_blank"
                                                className="text-[11px] text-text-muted hover:text-text-primary underline"
                                            >
                                                Preview ↗
                                            </Link>
                                        </div>

                                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                                            {c.collection_type === 'curated' ? (
                                                <span className="text-[11px] text-text-muted">
                                                    {c.curated_count || 0} hand-picked tracks
                                                </span>
                                            ) : (
                                                <>
                                                    {ruleTags.map((t) => (
                                                        <span
                                                            key={t}
                                                            className="px-2 py-0.5 text-[10px] rounded-full bg-background-primary border border-border text-text-secondary"
                                                        >
                                                            #{t}
                                                        </span>
                                                    ))}
                                                    {(rules.theme_types || []).map((tt) => (
                                                        <span
                                                            key={tt}
                                                            className="px-2 py-0.5 text-[10px] rounded-full bg-accent-primary/15 text-accent-primary font-bold"
                                                        >
                                                            {tt}
                                                        </span>
                                                    ))}
                                                </>
                                            )}
                                        </div>
                                    </div>

                                    <div className="flex justify-end gap-2 pt-2 border-t border-border/60">
                                        <button
                                            onClick={() => openEditModal(c)}
                                            className="px-3 py-1.5 rounded-lg text-xs font-bold text-text-secondary hover:text-accent-primary hover:bg-background-hover transition-colors"
                                        >
                                            Edit
                                        </button>
                                        <button
                                            onClick={() => setDeleteModal({ isOpen: true, id: c.id, title: c.title })}
                                            className="px-3 py-1.5 rounded-lg text-xs font-bold text-text-secondary hover:text-error hover:bg-background-hover transition-colors"
                                        >
                                            Delete
                                        </button>
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            {/* CREATE / EDIT MODAL */}
            {isModalOpen && createPortal(
    <div
        onClick={() => setIsModalOpen(false)}
        className="fixed inset-0 z-[110] flex items-center justify-center bg-background-primary/85 backdrop-blur-sm p-4 sm:p-6 animate-fade-in"
    >
        <form
            onSubmit={handleSave}
            onClick={(e) => e.stopPropagation()}
            className="bg-background-secondary border border-border rounded-2xl w-full max-w-5xl max-h-[88vh] flex flex-col shadow-2xl overflow-hidden"
        >
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-border shrink-0">
                <h3 className="font-bold text-lg text-text-primary">
                    {editingId ? 'Edit Collection' : 'New Collection'}
                </h3>
                <button
                    type="button"
                    onClick={() => setIsModalOpen(false)}
                    className="text-text-muted hover:text-text-primary p-1 text-lg leading-none"
                >
                    ✕
                </button>
            </div>

            {/* 2-Column Body */}
            <div className="p-6 overflow-y-auto grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* LEFT COLUMN: Metadata & Cover */}
                <div className="flex flex-col gap-4">
                    <div
                        onClick={() => coverInputRef.current?.click()}
                        className="w-full h-36 bg-background-primary border-2 border-dashed border-border rounded-xl flex items-center justify-center cursor-pointer hover:border-accent-primary overflow-hidden relative transition-colors shrink-0"
                    >
                        {coverPreview ? (
                            <img src={coverPreview} alt="Cover preview" className="w-full h-full object-cover" />
                        ) : (
                            <span className="text-xs text-text-muted text-center px-4">
                                Optional: Click to upload banner cover (defaults to first track art)
                            </span>
                        )}
                    </div>
                    <input
                        type="file"
                        ref={coverInputRef}
                        onChange={handleCoverChange}
                        accept="image/*"
                        className="hidden"
                    />

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <input
                            required
                            type="text"
                            placeholder="Title (e.g. Late Night EDs)"
                            value={form.title}
                            onChange={(e) => handleTitleChange(e.target.value)}
                            className="bg-background-primary border border-border rounded-lg p-3 text-sm text-text-primary focus:border-accent-primary outline-none"
                        />
                        <input
                            required
                            type="text"
                            placeholder="Slug (e.g. late-night-eds)"
                            value={form.slug}
                            onChange={(e) => {
                                setSlugTouched(true);
                                setForm((prev) => ({ ...prev, slug: e.target.value }));
                            }}
                            className="bg-background-primary border border-border rounded-lg p-3 text-sm text-text-primary focus:border-accent-primary outline-none font-mono"
                        />
                    </div>

                    <input
                        type="text"
                        placeholder="Subtitle (Optional)"
                        value={form.subtitle}
                        onChange={(e) => setForm((prev) => ({ ...prev, subtitle: e.target.value }))}
                        className="bg-background-primary border border-border rounded-lg p-3 text-sm text-text-primary focus:border-accent-primary outline-none"
                    />

                    <textarea
                        rows="3"
                        placeholder="Description (Optional)"
                        value={form.description}
                        onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
                        className="bg-background-primary border border-border rounded-lg p-3 text-sm text-text-primary focus:border-accent-primary outline-none resize-none"
                    />
                </div>

                {/* RIGHT COLUMN: Dynamic Rules or Curated Songs */}
                <div className="flex flex-col gap-4">
                    <div className="flex bg-background-primary p-1 rounded-xl border border-border shrink-0">
                        {['dynamic', 'curated'].map((type) => (
                            <button
                                key={type}
                                type="button"
                                onClick={() => setForm((prev) => ({ ...prev, collection_type: type }))}
                                className={`flex-1 py-2 rounded-lg text-xs font-bold uppercase tracking-wider transition-all ${
                                    form.collection_type === type
                                        ? 'bg-accent-primary text-background-primary'
                                        : 'text-text-secondary hover:text-text-primary'
                                }`}
                            >
                                {type === 'dynamic' ? 'Dynamic (Tag Rules)' : 'Curated (Hand-Picked)'}
                            </button>
                        ))}
                    </div>

                    {form.collection_type === 'dynamic' ? (
                        <div className="space-y-4 bg-background-primary/50 border border-border rounded-xl p-4 flex-1">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-xs font-bold uppercase tracking-wider text-text-secondary">
                                    Theme Types
                                </span>
                                <div className="flex gap-1.5">
                                    {THEME_TYPES.map((tt) => {
                                        const active = form.theme_types.includes(tt);
                                        return (
                                            <button
                                                key={tt}
                                                type="button"
                                                onClick={() => toggleThemeType(tt)}
                                                className={`px-2.5 py-1 rounded-md text-xs font-bold border transition-colors ${
                                                    active
                                                        ? 'bg-accent-primary text-background-primary border-accent-primary'
                                                        : 'bg-background-secondary text-text-secondary border-border hover:border-border-hover'
                                                }`}
                                            >
                                                {tt}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>

                            <div className="flex items-center justify-between gap-3">
                                <span className="text-xs font-bold uppercase tracking-wider text-text-secondary">
                                    Tag Match Mode
                                </span>
                                <select
                                    value={form.match_mode}
                                    onChange={(e) => setForm((prev) => ({ ...prev, match_mode: e.target.value }))}
                                    className="bg-background-secondary border border-border rounded-lg px-3 py-1.5 text-xs text-text-primary outline-none"
                                >
                                    <option value="any">Match ANY selected tag</option>
                                    <option value="all">Match ALL selected tags</option>
                                </select>
                            </div>

                            <div>
                                <input
                                    type="text"
                                    placeholder="Filter tags..."
                                    value={tagSearch}
                                    onChange={(e) => setTagSearch(e.target.value)}
                                    className="w-full bg-background-secondary border border-border rounded-lg px-3 py-2 text-xs text-text-primary mb-2 outline-none focus:border-accent-primary"
                                />
                                <div className="flex flex-wrap gap-1.5 max-h-48 overflow-y-auto pr-1">
                                    {filteredTags.map((t) => {
                                        const active = form.tags.includes(t.name.toLowerCase());
                                        return (
                                            <button
                                                key={t.id || t.name}
                                                type="button"
                                                onClick={() => toggleTag(t.name)}
                                                className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-colors ${
                                                    active
                                                        ? 'bg-accent-primary text-background-primary border-accent-primary'
                                                        : 'bg-background-secondary text-text-secondary border-border hover:border-border-hover'
                                                }`}
                                            >
                                                #{t.name}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        </div>
                    ) : (
                        <div className="space-y-3 bg-background-primary/50 border border-border rounded-xl p-4 flex-1">
                            <input
                                type="text"
                                placeholder="Search songs to add..."
                                value={songQuery}
                                onChange={(e) => setSongQuery(e.target.value)}
                                className="w-full bg-background-secondary border border-border rounded-lg px-3 py-2 text-xs text-text-primary outline-none focus:border-accent-primary"
                            />

                            {isSearchingSongs && <p className="text-[11px] text-text-muted">Searching...</p>}

                            {songResults.length > 0 && (
                                <div className="max-h-32 overflow-y-auto divide-y divide-border bg-background-secondary rounded-lg border border-border">
                                    {songResults.map((song) => {
                                        const added = curatedSongs.some((s) => s.id === song.id);
                                        return (
                                            <div key={song.id} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                                                <div className="min-w-0">
                                                    <p className="font-bold text-text-primary truncate">{song.title}</p>
                                                    <p className="text-[11px] text-text-secondary truncate">
                                                        {song.artist} {song.anime ? `• ${song.anime}` : ''}
                                                    </p>
                                                </div>
                                                <button
                                                    type="button"
                                                    disabled={added}
                                                    onClick={() => addCuratedSong(song)}
                                                    className={`px-2.5 py-1 rounded text-[11px] font-bold shrink-0 ${
                                                        added
                                                            ? 'text-text-muted bg-background-primary'
                                                            : 'bg-accent-primary text-background-primary hover:opacity-90'
                                                    }`}
                                                >
                                                    {added ? 'Added' : '+ Add'}
                                                </button>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}

                            <div className="space-y-1.5 max-h-48 overflow-y-auto">
                                <p className="text-[11px] font-bold uppercase tracking-wider text-text-muted">
                                    Selected Tracks ({curatedSongs.length})
                                </p>
                                {curatedSongs.map((song, idx) => (
                                    <div key={song.id} className="flex items-center justify-between gap-2 bg-background-secondary border border-border rounded-lg px-3 py-1.5 text-xs">
                                        <span className="truncate text-text-primary font-medium">
                                            {idx + 1}. {song.title}
                                        </span>
                                        <div className="flex items-center gap-1 shrink-0">
                                            <button type="button" onClick={() => moveCuratedSong(idx, -1)} className="px-1.5 text-text-muted hover:text-text-primary" title="Move up">↑</button>
                                            <button type="button" onClick={() => moveCuratedSong(idx, 1)} className="px-1.5 text-text-muted hover:text-text-primary" title="Move down">↓</button>
                                            <button type="button" onClick={() => removeCuratedSong(song.id)} className="px-1.5 text-text-muted hover:text-error" title="Remove">✕</button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            </div>

            {/* Sticky Footer Actions */}
            <div className="flex justify-end gap-3 px-6 py-4 border-t border-border shrink-0 bg-background-secondary">
                <button
                    type="button"
                    onClick={() => setIsModalOpen(false)}
                    className="px-5 py-2.5 rounded-xl font-bold text-sm text-text-secondary hover:text-text-primary hover:bg-background-hover transition-colors"
                >
                    Cancel
                </button>
                <button
                    type="submit"
                    disabled={isSubmitting}
                    className="px-6 py-2.5 bg-accent-primary text-background-primary rounded-xl font-bold text-sm hover:bg-accent-hover transition-colors shadow-lg shadow-accent-primary/20"
                >
                    {isSubmitting ? 'Saving...' : editingId ? 'Update Collection' : 'Create Collection'}
                </button>
            </div>
        </form>
    </div>,
    document.body
)}

            <ConfirmDialog
                isOpen={deleteModal.isOpen}
                onClose={() => setDeleteModal({ isOpen: false, id: null, title: '' })}
                onConfirm={executeDelete}
                title="Delete Collection"
                message={`Delete "${deleteModal.title}" permanently? Any hero banner pointing to /collection/${deleteModal.title} will need its URL updated.`}
                confirmText="Delete"
                isDestructive={true}
            />
        </div>
    );
};

export default CollectionManager;