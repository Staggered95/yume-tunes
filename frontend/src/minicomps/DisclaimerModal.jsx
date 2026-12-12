import React, { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';

export const DISCLAIMER_STORAGE_KEY = 'yumetunes_disclaimer_ack';
const EXEMPT_PATHS = ['/dmca', '/privacy', '/terms', '/contact'];

const DisclaimerModal = ({ isAcknowledged, onAcknowledge }) => {
    const { pathname } = useLocation();
    const isExempt = EXEMPT_PATHS.includes(pathname);
    const shouldShow = !isAcknowledged && !isExempt;

    useEffect(() => {
        if (!shouldShow) return;
        const prev = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        return () => {
            document.body.style.overflow = prev;
        };
    }, [shouldShow]);

    if (!shouldShow) return null;

    const handleContinue = () => {
        try {
            localStorage.setItem(DISCLAIMER_STORAGE_KEY, 'true');
        } catch {
            // ignore storage errors in private mode
        }
        onAcknowledge();
    };

    return (
        <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="disclaimer-title"
            className="fixed inset-0 z-[110] flex items-center justify-center bg-black/80 backdrop-blur-md p-4 animate-in fade-in duration-200"
        >
            <div className="bg-background-secondary border border-border rounded-2xl w-full max-w-md p-6 shadow-2xl space-y-5">
                <div className="space-y-1">
                    <span className="inline-block text-[10px] font-black uppercase tracking-widest px-2 py-0.5 rounded-md bg-accent-primary/15 text-accent-primary">
                        Notice
                    </span>
                    <h2 id="disclaimer-title" className="text-xl font-black text-text-primary tracking-tight">
                        Welcome to YumeTunes
                    </h2>
                </div>

                <ul className="space-y-2.5 text-sm text-text-secondary leading-relaxed">
                    <li className="flex items-start gap-2.5">
                        <span className="text-accent-primary font-bold mt-0.5">•</span>
                        <span>
                            YumeTunes is a <strong className="text-text-primary">non-commercial, ad-free personal and educational project</strong> built to explore full-stack web audio and synced lyrics.
                        </span>
                    </li>
                    <li className="flex items-start gap-2.5">
                        <span className="text-accent-primary font-bold mt-0.5">•</span>
                        <span>
                            All music, lyrics, and artwork belong to their <strong className="text-text-primary">respective copyright holders</strong>.
                        </span>
                    </li>
                    <li className="flex items-start gap-2.5">
                        <span className="text-accent-primary font-bold mt-0.5">•</span>
                        <span>
                            Rights holders can request immediate content removal via our{' '}
                            <Link to="/dmca" className="text-accent-primary font-semibold hover:underline">
                                DMCA page
                            </Link>.
                        </span>
                    </li>
                </ul>

                <div className="pt-1 space-y-2.5">
                    <button
                        type="button"
                        onClick={handleContinue}
                        className="w-full py-3 rounded-xl bg-accent-primary text-background-primary font-black text-sm uppercase tracking-wider hover:opacity-90 active:scale-[0.99] transition-all cursor-pointer"
                    >
                        Continue to YumeTunes
                    </button>
                    <p className="text-[11px] text-text-muted text-center">
                        By continuing, you acknowledge our{' '}
                        <Link to="/terms" className="hover:text-text-primary underline">Terms</Link>
                        {' '}and{' '}
                        <Link to="/privacy" className="hover:text-text-primary underline">Privacy Policy</Link>.
                    </p>
                </div>
            </div>
        </div>
    );
};

export default DisclaimerModal;