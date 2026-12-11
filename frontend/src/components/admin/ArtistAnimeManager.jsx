import React, { useState, useEffect } from 'react';
import { useToast } from '../../context/ToastContext';
import api from '../../api/axios';
import ConfirmDialog from '../../minicomps/ConfirmDialog';

const ArtistAnimeManager = () => {
    const { addToast } = useToast();

    const [activeTab, setActiveTab] = useState('artists');
    const [filterMode, setFilterMode] = useState('all'); // 'all' | 'stale'
    const [data, setData] = useState([]);
    const [isLoading, setIsLoading] = useState(true);

    const [searchQuery, setSearchQuery] = useState('');
    const [editingItem, setEditingItem] = useState(null);
    const [editName, setEditName] = useState('');
    const [isSaving, setIsSaving] = useState(false);

    // Separate step states so ConfirmDialog closing step 1 never clears step 2
    const [step1Target, setStep1Target] = useState(null);
    const [step2Target, setStep2Target] = useState(null);

    useEffect(() => {
        fetchData();
        setSearchQuery('');
        setFilterMode('all');
    }, [activeTab]);

    const fetchData = async () => {
        setIsLoading(true);
        try {
            const endpoint = activeTab === 'artists' ? '/admin/artists' : '/admin/animes';
            const response = await api.get(endpoint);

            if (response.data.success) {
                setData(response.data.data);
            } else {
                addToast(`Failed to load ${activeTab}`, 'error');
            }
        } catch (error) {
            addToast(`Network error loading ${activeTab}`, 'error');
        } finally {
            setIsLoading(false);
        }
    };

    const staleCount = data.filter((item) => (item.song_count ?? 0) === 0).length;

    const filteredData = data.filter((item) => {
        if (filterMode === 'stale' && (item.song_count ?? 0) !== 0) return false;
        return item.name.toLowerCase().includes(searchQuery.toLowerCase());
    });

    const executeDelete = async (target) => {
        if (!target) return;
        try {
            const endpoint = activeTab === 'artists' ? `/admin/artists/${target.id}` : `/admin/animes/${target.id}`;
            const response = await api.delete(endpoint);

            if (response.data.success) {
                addToast(response.data.message || `${target.name} deleted!`, 'success');
                setData((prev) => prev.filter((item) => item.id !== target.id));
            } else {
                addToast(response.data.message || 'Delete failed', 'error');
            }
        } catch (error) {
            addToast(error.response?.data?.message || 'Error deleting item', 'error');
        }
    };

    const handleStep1Confirm = () => {
        if (!step1Target) return;
        const target = step1Target;
        setStep1Target(null);

        if ((target.song_count ?? 0) === 0) {
            executeDelete(target);
        } else {
            setStep2Target(target);
        }
    };

    const handleStep2Confirm = () => {
        const target = step2Target;
        setStep2Target(null);
        executeDelete(target);
    };

    const handleEditClick = (item) => {
        setEditingItem(item);
        setEditName(item.name);
    };

    const handleSaveEdit = async (e) => {
        e.preventDefault();
        if (!editName.trim()) return addToast('Name cannot be empty', 'warning');

        setIsSaving(true);
        try {
            const endpoint = activeTab === 'artists' ? `/admin/artists/${editingItem.id}` : `/admin/animes/${editingItem.id}`;
            const response = await api.put(endpoint, { name: editName.trim() });

            if (response.data.success) {
                addToast('Updated successfully!', 'success');
                setData((prev) =>
                    prev.map((item) => (item.id === editingItem.id ? { ...item, name: editName.trim() } : item))
                );
                setEditingItem(null);
            } else {
                addToast(response.data.message || 'Update failed', 'error');
            }
        } catch (error) {
            addToast(error.response?.data?.message || 'Error updating item', 'error');
        } finally {
            setIsSaving(false);
        }
    };

    const entityLabel = activeTab === 'artists' ? 'Artist' : 'Anime';

    const getStep1Message = (target) => {
        if (!target) return '';
        const count = target.song_count ?? 0;
        if (count === 0) {
            return `"${target.name}" has 0 linked songs (stale). Safe to remove permanently.`;
        }
        if (activeTab === 'artists') {
            const primary = target.primary_song_count ?? count;
            return `WARNING: "${target.name}" is linked to ${count} song(s). Deleting this artist will permanently delete ${primary} song(s) where they are the primary artist (including audio files, lyrics, and listening history) and unlink them from any featured tracks.`;
        }
        return `WARNING: "${target.name}" has ${count} song(s) linked. Deleting this anime will permanently CASCADE-DELETE all ${count} song(s), their audio files, covers, lyrics, playlists entries, and listening history.`;
    };

    return (
        <div className="animate-in fade-in space-y-6 relative">
            {/* Header & Tabs */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                    <h2 className="text-2xl font-bold text-text-primary tracking-tight">Database Entities</h2>
                    <p className="text-sm text-text-secondary mt-1">
                        Manage Artists and Anime series, or clean up stale entries with 0 songs.
                    </p>
                </div>

                <div className="flex bg-background-secondary border border-border rounded-xl p-1">
                    <button
                        onClick={() => setActiveTab('artists')}
                        className={`flex-1 px-6 py-2 rounded-lg text-sm font-bold transition-all ${
                            activeTab === 'artists'
                                ? 'bg-background-active text-text-primary shadow-sm'
                                : 'text-text-secondary hover:text-text-primary'
                        }`}
                    >
                        Artists
                    </button>
                    <button
                        onClick={() => setActiveTab('animes')}
                        className={`flex-1 px-6 py-2 rounded-lg text-sm font-bold transition-all ${
                            activeTab === 'animes'
                                ? 'bg-background-active text-text-primary shadow-sm'
                                : 'text-text-secondary hover:text-text-primary'
                        }`}
                    >
                        Anime
                    </button>
                </div>
            </div>

            {/* Search + Filter Pills */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
                <div className="relative flex-1 max-w-md">
                    <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                        <svg className="w-5 h-5 text-text-muted" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                        </svg>
                    </div>
                    <input
                        type="text"
                        placeholder={`Search ${activeTab}...`}
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="w-full bg-background-secondary border border-border rounded-xl pl-11 pr-4 py-3 text-sm font-medium text-text-primary focus:outline-none focus:border-accent-primary focus:ring-1 focus:ring-accent-primary transition-all shadow-sm placeholder-text-muted"
                    />
                </div>

                <div className="flex items-center gap-2">
                    <button
                        onClick={() => setFilterMode('all')}
                        className={`px-4 py-2 rounded-full text-xs font-bold border transition-all ${
                            filterMode === 'all'
                                ? 'bg-accent-primary text-background-primary border-accent-primary'
                                : 'bg-background-secondary text-text-secondary border-border hover:text-text-primary'
                        }`}
                    >
                        All ({data.length})
                    </button>
                    <button
                        onClick={() => setFilterMode('stale')}
                        className={`px-4 py-2 rounded-full text-xs font-bold border transition-all ${
                            filterMode === 'stale'
                                ? 'bg-accent-primary text-background-primary border-accent-primary'
                                : 'bg-background-secondary text-text-secondary border-border hover:text-text-primary'
                        }`}
                    >
                        Stale / 0 Songs ({staleCount})
                    </button>
                </div>
            </div>

            {/* Data Table */}
            <div className="bg-background-secondary border border-border rounded-2xl overflow-hidden hover:border-border-hover transition-all duration-300">
                {isLoading ? (
                    <div className="p-8 text-center text-text-muted animate-pulse">Loading data...</div>
                ) : filteredData.length === 0 ? (
                    <div className="p-8 text-center text-text-muted">
                        {filterMode === 'stale'
                            ? `No stale ${activeTab} found.`
                            : `No results found for "${searchQuery}".`}
                    </div>
                ) : (
                    <div className="overflow-x-auto max-h-[600px] overflow-y-auto scrollbar-none">
                        <table className="w-full text-left border-collapse relative">
                            <thead className="sticky top-0 z-10 bg-background-secondary border-b border-border shadow-sm">
                                <tr>
                                    <th className="p-4 text-xs font-black uppercase tracking-widest text-text-muted">ID</th>
                                    <th className="p-4 text-xs font-black uppercase tracking-widest text-text-muted">Name</th>
                                    <th className="p-4 text-xs font-black uppercase tracking-widest text-text-muted">Songs</th>
                                    <th className="p-4 text-xs font-black uppercase tracking-widest text-text-muted text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-border/50">
                                {filteredData.map((item) => {
                                    const isStale = (item.song_count ?? 0) === 0;
                                    return (
                                        <tr key={item.id} className="hover:bg-background-active/30 transition-colors group">
                                            <td className="p-4 text-sm font-mono text-text-muted w-16">{item.id}</td>
                                            <td className="p-4 text-sm font-bold text-text-primary">{item.name}</td>
                                            <td className="p-4 text-xs">
                                                {isStale ? (
                                                    <span className="px-2 py-0.5 rounded-full font-bold bg-warning/15 text-warning border border-warning/30">
                                                        Stale (0)
                                                    </span>
                                                ) : (
                                                    <span className="text-text-secondary font-mono">
                                                        {item.song_count} {item.song_count === 1 ? 'song' : 'songs'}
                                                    </span>
                                                )}
                                            </td>
                                            <td className="p-4 flex justify-end gap-3 opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity">
                                                <button
                                                    onClick={() => handleEditClick(item)}
                                                    className="px-3 py-1.5 rounded-lg text-xs font-bold text-text-secondary bg-background-primary border border-border hover:text-accent-primary hover:border-accent-primary transition-colors"
                                                >
                                                    Edit
                                                </button>
                                                <button
                                                    onClick={() => setStep1Target(item)}
                                                    className="px-3 py-1.5 rounded-lg text-xs font-bold text-error bg-error/10 border border-transparent hover:border-error/30 transition-colors"
                                                >
                                                    Delete
                                                </button>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            {/* Edit Modal */}
            {editingItem && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
                    <div className="bg-background-secondary border border-border rounded-2xl p-6 w-full max-w-md shadow-2xl animate-in zoom-in-95 duration-200">
                        <h3 className="text-lg font-black text-text-primary mb-4">Edit {entityLabel}</h3>
                        <form onSubmit={handleSaveEdit}>
                            <div className="space-y-4">
                                <div>
                                    <label className="block text-xs font-bold uppercase tracking-widest text-text-muted mb-1">
                                        Name / Title
                                    </label>
                                    <input
                                        type="text"
                                        value={editName}
                                        onChange={(e) => setEditName(e.target.value)}
                                        className="w-full bg-background-primary border border-border rounded-xl px-4 py-3 text-sm text-text-primary focus:outline-none focus:border-accent-primary focus:ring-1 focus:ring-accent-primary transition-all"
                                        autoFocus
                                    />
                                </div>
                            </div>

                            <div className="flex items-center justify-end gap-3 mt-8">
                                <button
                                    type="button"
                                    onClick={() => setEditingItem(null)}
                                    className="px-5 py-2.5 rounded-xl text-sm font-bold text-text-secondary hover:bg-background-hover transition-colors"
                                    disabled={isSaving}
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    className="px-5 py-2.5 rounded-xl text-sm font-black text-background-primary bg-accent-primary hover:bg-accent-hover transition-colors shadow-lg shadow-accent-primary/20 flex items-center gap-2"
                                    disabled={isSaving}
                                >
                                    {isSaving ? 'Saving...' : 'Save Changes'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Step 1 Confirm Dialog */}
            <ConfirmDialog
                isOpen={Boolean(step1Target)}
                onClose={() => setStep1Target(null)}
                onConfirm={handleStep1Confirm}
                title={`Delete ${entityLabel}`}
                message={getStep1Message(step1Target)}
                confirmText={(step1Target?.song_count ?? 0) === 0 ? 'Delete' : 'I Understand, Continue →'}
                cancelText="Cancel"
                isDestructive={true}
            />

            {/* Step 2 Confirm Dialog (only for non-empty entities) */}
            <ConfirmDialog
                isOpen={Boolean(step2Target)}
                onClose={() => setStep2Target(null)}
                onConfirm={handleStep2Confirm}
                title={`Final Confirmation: Delete "${step2Target?.name}"`}
                message={`This is irreversible. You are about to permanently wipe "${step2Target?.name}" and its linked songs from the database and disk. Proceed?`}
                confirmText="Yes, Permanently Delete Everything"
                cancelText="Abort"
                isDestructive={true}
            />
        </div>
    );
};

export default ArtistAnimeManager;