import { useState, useEffect, useCallback, useRef } from 'react';
import api from '../api/axios';

export const usePagination = (endpoint, queryParams, resetDependency) => {
    const [data, setData] = useState([]);
    const [total, setTotal] = useState(null);
    const [meta, setMeta] = useState(null);
    const [error, setError] = useState(null);
    const [loading, setLoading] = useState(true);
    const [hasMore, setHasMore] = useState(true);
    const [cursor, setCursor] = useState({ page: 1, dep: resetDependency });

    const paramsRef = useRef(queryParams);
    paramsRef.current = queryParams;

    const prevDepRef = useRef(resetDependency);

    useEffect(() => {
        if (prevDepRef.current === resetDependency) return;
        prevDepRef.current = resetDependency;

        setData([]);
        setTotal(null);
        setMeta(null);
        setError(null);
        setHasMore(true);
        setLoading(true);
        setCursor({ page: 1, dep: resetDependency });
    }, [resetDependency]);

    useEffect(() => {
        if (cursor.dep !== resetDependency) return;
        if (cursor.page > 1 && !hasMore) return;

        const controller = new AbortController();

        const fetchData = async () => {
            setLoading(true);
            setError(null);
            try {
                const response = await api.get(endpoint, {
                    params: { ...paramsRef.current, page: cursor.page, limit: 20 },
                    signal: controller.signal,
                });

                const { data: newItems = [], pagination = {}, success, ...rest } = response.data || {};

                setData((prev) => (cursor.page === 1 ? newItems : [...prev, ...newItems]));
                setHasMore(Boolean(pagination.hasMore));
                if (typeof pagination.total === 'number') {
                    setTotal(pagination.total);
                }
                if (cursor.page === 1 && Object.keys(rest).length > 0) {
                    setMeta(rest);
                }
            } catch (err) {
                if (err.name === 'CanceledError' || err.code === 'ERR_CANCELED') return;
                console.error('Pagination error:', err);
                setError(err);
                setHasMore(false);
            } finally {
                if (!controller.signal.aborted) {
                    setLoading(false);
                }
            }
        };

        fetchData();
        return () => controller.abort();
    }, [cursor, endpoint, resetDependency]);

    const loadNextPage = useCallback(() => {
        if (!loading && hasMore) {
            setCursor((prev) => ({ ...prev, page: prev.page + 1 }));
        }
    }, [loading, hasMore]);

    const fetchAll = useCallback(async ({ limit = 500 } = {}) => {
        if (!hasMore && data.length > 0) {
            return data;
        }

        const allItems = [];
        let currentPage = 1;
        let more = true;

        while (more && currentPage <= 20) {
            const response = await api.get(endpoint, {
                params: { ...paramsRef.current, page: currentPage, limit },
            });

            const pageItems = response.data?.data || [];
            allItems.push(...pageItems);
            more = Boolean(response.data?.pagination?.hasMore) && pageItems.length > 0;
            currentPage += 1;
        }

        return allItems;
    }, [endpoint, hasMore, data]);

    return { data, total, meta, error, loading, hasMore, loadNextPage, fetchAll };
};