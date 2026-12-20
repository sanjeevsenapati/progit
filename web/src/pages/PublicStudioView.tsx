import React, { useEffect, useState } from 'react';
import { api, StudioItem } from '../lib/api';
import { MarkdownViewer } from '../components/MarkdownViewer';
import { StudioFileViewer } from '../components/StudioFileViewer';
import {
  DeckPresenterModal,
  markdownToSlides,
  parseDeckSlides,
  SlideCanvas,
} from '../components/DeckPresenter';
import { BookOpen, Play, Presentation, ChevronLeft, ChevronRight } from 'lucide-react';

export const PublicStudioView: React.FC<{ owner: string; slug: string }> = ({ owner, slug }) => {
  const [item, setItem] = useState<StudioItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [slideIdx, setSlideIdx] = useState(0);
  const [presenting, setPresenting] = useState(false);

  useEffect(() => {
    setLoading(true);
    api
      .getStudioItem(owner, slug)
      .then(res => {
        setItem(res.item);
        setError('');
      })
      .catch(err => setError(err?.message || 'Unable to load shared item'))
      .finally(() => setLoading(false));
  }, [owner, slug]);

  if (loading) {
    return (
      <div className="py-24 text-center text-sm text-gray-500 dark:text-dark-muted">
        Loading shared document...
      </div>
    );
  }

  if (error || !item) {
    return (
      <div className="max-w-xl mx-auto py-24 px-4 text-center space-y-3">
        <h1 className="text-xl font-bold text-gray-900 dark:text-white">Not Available</h1>
        <p className="text-sm text-gray-500 dark:text-dark-muted">
          {error || 'This document or deck is private or does not exist.'}
        </p>
      </div>
    );
  }

  if (item.kind === 'file') {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-4">
        <div>
          <div className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
            @{item.owner_name} · {item.folder}
          </div>
          <h1 className="text-2xl font-extrabold text-gray-900 dark:text-white">{item.title}</h1>
        </div>
        <StudioFileViewer title={item.title} summary={item.summary} content={item.content} />
      </div>
    );
  }

  if (item.kind === 'deck') {
    const slides = parseDeckSlides(item.content, item.title);
    const current = slides[Math.min(slideIdx, slides.length - 1)];
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center space-x-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <Presentation className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-gray-900 dark:text-white">{item.title}</h1>
              <p className="text-xs text-gray-500 dark:text-dark-muted">
                @{item.owner_name} · {item.folder} · {slides.length} slides
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setPresenting(true)}
            className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            <span>Present Fullscreen</span>
          </button>
        </div>

        <SlideCanvas
          slide={current}
          themeKey={item.theme}
          slideNumber={slideIdx + 1}
          totalSlides={slides.length}
        />

        <div className="flex items-center justify-center space-x-3">
          <button
            type="button"
            disabled={slideIdx === 0}
            onClick={() => setSlideIdx(i => Math.max(0, i - 1))}
            className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-lg border border-gray-200 dark:border-dark-border text-xs font-semibold disabled:opacity-40 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Previous</span>
          </button>
          <span className="text-xs font-mono text-gray-500 dark:text-dark-muted">
            {slideIdx + 1} / {slides.length}
          </span>
          <button
            type="button"
            disabled={slideIdx >= slides.length - 1}
            onClick={() => setSlideIdx(i => Math.min(slides.length - 1, i + 1))}
            className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-lg border border-gray-200 dark:border-dark-border text-xs font-semibold disabled:opacity-40 cursor-pointer"
          >
            <span>Next</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {presenting && (
          <DeckPresenterModal
            title={item.title}
            slides={slides}
            themeKey={item.theme}
            initialIndex={slideIdx}
            onClose={() => setPresenting(false)}
          />
        )}
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8">
      <div className="rounded-2xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface overflow-hidden">
        <div className="px-6 sm:px-8 py-6 border-b border-gray-100 dark:border-dark-border flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center space-x-2 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
              <BookOpen className="w-4 h-4" />
              <span>@{item.owner_name} · {item.folder}</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-gray-900 dark:text-white tracking-tight">
              {item.title}
            </h1>
            {item.summary && (
              <p className="text-sm text-gray-500 dark:text-dark-muted">{item.summary}</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => setPresenting(true)}
            className="inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            <span>Present</span>
          </button>
        </div>
        <div className="p-6 sm:p-8">
          <MarkdownViewer content={item.content} />
        </div>
      </div>
      {presenting && (
        <DeckPresenterModal
          title={item.title}
          slides={markdownToSlides(item.content, item.title)}
          themeKey={item.theme}
          onClose={() => setPresenting(false)}
        />
      )}
    </div>
  );
};
