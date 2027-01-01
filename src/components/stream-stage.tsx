'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ExternalLink, GripVertical, Maximize, Minimize, Plus, X } from 'lucide-react';
import { Hint } from '@/components/ui/tooltip';

export const MAX_STREAMS = 4;
export const STREAM_DRAG_TYPE = 'text/bootcamper';

export interface Stream {
  id: string;
  title: string;
  twitchLogin: string;
}

interface StreamStageProps {
  /** Streams in display order. */
  streams: Stream[];
  onChange: (ids: string[]) => void;
  /** Bootcamper being dragged in from elsewhere on the page. */
  incomingId: string | null;
  emptyMessage: React.ReactNode;
}

const moved = (ids: string[], id: string, to: number) => {
  const next = ids.filter((other) => other !== id);
  next.splice(to, 0, id);
  return next;
};

function embedUrl(twitchLogin: string) {
  // Twitch only plays inside pages whose hostname is listed as a parent.
  const parent = typeof window === 'undefined' ? 'localhost' : window.location.hostname;
  return `https://player.twitch.tv/?channel=${encodeURIComponent(twitchLogin)}&parent=${parent}&autoplay=false`;
}

function subscribeFullscreen(onChange: () => void) {
  document.addEventListener('fullscreenchange', onChange);
  return () => document.removeEventListener('fullscreenchange', onChange);
}

const controlClass = 'rounded-md p-1.5 text-gray-300 hover:bg-neutral-700 hover:text-white focus-visible:outline-2 focus-visible:outline-purple-400';

export function StreamStage({ streams, onChange, incomingId, emptyMessage }: StreamStageProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const lastOverRef = useRef<string | null>(null);
  const [drag, setDrag] = useState<{ id: string; x: number; y: number } | null>(null);
  const [incomingOver, setIncomingOver] = useState<string | null>(null);
  const isFullscreen = useSyncExternalStore(
    subscribeFullscreen,
    () => document.fullscreenElement !== null && document.fullscreenElement === stageRef.current,
    () => false,
  );
  const canFullscreen = useSyncExternalStore(subscribeFullscreen, () => document.fullscreenEnabled, () => false);

  const ids = streams.map((stream) => stream.id);
  // Tiles keep a stable DOM order and are positioned with CSS `order`:
  // moving an iframe in the DOM would reload the player.
  const tiles = [...streams].sort((a, b) => a.id.localeCompare(b.id));
  const dragged = drag && streams.find((stream) => stream.id === drag.id);
  const accepting = incomingId !== null && !ids.includes(incomingId);
  const full = streams.length >= MAX_STREAMS;

  useEffect(() => {
    if (!drag) return;
    const cancel = (event: KeyboardEvent) => event.key === 'Escape' && setDrag(null);
    window.addEventListener('keydown', cancel);
    return () => window.removeEventListener('keydown', cancel);
  }, [drag]);

  const toggleFullscreen = () => {
    const request = document.fullscreenElement ? document.exitFullscreen() : stageRef.current?.requestFullscreen();
    request?.catch((error) => console.error('Fullscreen failed:', error));
  };

  const handlePointerMove = (event: React.PointerEvent) => {
    if (!drag) return;
    setDrag({ id: drag.id, x: event.clientX, y: event.clientY });
    const over = document.elementFromPoint(event.clientX, event.clientY)
      ?.closest<HTMLElement>('[data-stream-id]')?.dataset.streamId ?? null;
    // Reorder only on entering a tile, so tiles of different sizes don't flicker.
    if (over && over !== lastOverRef.current && over !== drag.id) onChange(moved(ids, drag.id, ids.indexOf(over)));
    lastOverRef.current = over;
  };

  const handleKeyDown = (event: React.KeyboardEvent, id: string) => {
    const step = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
    if (!step) return;
    event.preventDefault();
    const to = Math.min(Math.max(ids.indexOf(id) + step, 0), ids.length - 1);
    onChange(moved(ids, id, to));
  };

  /** Drops an incoming bootcamper onto a tile, replacing it when all slots are taken. */
  const drop = (event: React.DragEvent, targetId?: string) => {
    event.preventDefault();
    event.stopPropagation();
    setIncomingOver(null);
    const id = event.dataTransfer.getData(STREAM_DRAG_TYPE);
    if (!id || ids.includes(id)) return;
    const at = targetId ? ids.indexOf(targetId) : ids.length;
    if (!full) onChange(moved(ids, id, at));
    else if (targetId) onChange(ids.map((other) => (other === targetId ? id : other)));
  };

  const dragOver = (event: React.DragEvent, targetId: string) => {
    if (!event.dataTransfer.types.includes(STREAM_DRAG_TYPE)) return;
    event.preventDefault();
    event.stopPropagation();
    setIncomingOver(targetId);
  };

  const rows = streams.length > 2 ? 2 : 1;

  return (
    <div
      ref={stageRef}
      className={isFullscreen ? 'flex h-screen w-screen flex-col gap-2 bg-black p-2' : 'flex flex-col gap-2'}
      onDragOver={(event) => dragOver(event, 'stage')}
      onDrop={(event) => drop(event)}
    >
      {canFullscreen && streams.length > 0 && (
        <div className="flex items-center justify-between gap-2 text-xs text-gray-500">
          <span>Drag a stream by its title bar to rearrange.</span>
          <Hint label={isFullscreen ? 'Exit fullscreen (Esc)' : 'Show this layout fullscreen'} side="left">
            <button type="button" onClick={toggleFullscreen} className="flex items-center gap-2 rounded-lg border border-neutral-700 px-3 py-1.5 text-gray-300 hover:border-purple-500 hover:text-white">
              {isFullscreen ? <Minimize className="size-4" /> : <Maximize className="size-4" />}
              {isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
            </button>
          </Hint>
        </div>
      )}

      {streams.length === 0 ? (
        <div className={`flex aspect-video items-center justify-center rounded-xl border-2 border-dashed p-8 text-center transition-colors ${accepting ? 'border-purple-500 bg-purple-500/10' : 'border-neutral-800 bg-black/40'}`}>
          <div className="max-w-md text-gray-400">{accepting ? <p className="text-purple-200">Drop to start watching</p> : emptyMessage}</div>
        </div>
      ) : (
        <div
          className={`grid gap-2 ${streams.length === 1 ? 'grid-cols-1' : 'grid-cols-2'} ${isFullscreen ? 'min-h-0 flex-1' : ''}`}
          style={isFullscreen ? { gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` } : undefined}
        >
          {tiles.map((stream) => {
            const position = ids.indexOf(stream.id);
            const wide = streams.length === 3 && position === 2;
            const isDragged = drag?.id === stream.id;
            return (
              <div
                key={stream.id}
                data-stream-id={stream.id}
                style={{ order: position }}
                onDragOver={(event) => dragOver(event, stream.id)}
                onDrop={(event) => drop(event, stream.id)}
                className={`relative flex min-h-0 flex-col overflow-hidden rounded-xl bg-neutral-950 ring-1 transition-shadow ${wide ? 'col-span-2' : ''} ${isDragged ? 'ring-2 ring-purple-400 shadow-[0_0_30px_rgba(168,85,247,0.35)]' : 'ring-neutral-800 hover:ring-neutral-600'}`}
              >
                <div className="flex items-center gap-1 px-1.5 py-1">
                  <div
                    role="button"
                    tabIndex={0}
                    aria-label={`Move ${stream.title}. Use left and right arrow keys.`}
                    onPointerDown={(event) => {
                      if (event.button !== 0) return;
                      event.currentTarget.setPointerCapture(event.pointerId);
                      lastOverRef.current = stream.id;
                      setDrag({ id: stream.id, x: event.clientX, y: event.clientY });
                    }}
                    onPointerMove={handlePointerMove}
                    onPointerUp={() => setDrag(null)}
                    onPointerCancel={() => setDrag(null)}
                    onLostPointerCapture={() => setDrag(null)}
                    onKeyDown={(event) => handleKeyDown(event, stream.id)}
                    className="flex min-w-0 flex-1 cursor-grab touch-none select-none items-center gap-2 rounded-md px-1 py-1 text-sm text-gray-200 hover:bg-neutral-800 active:cursor-grabbing"
                  >
                    <GripVertical className="size-4 shrink-0 text-gray-500" />
                    <span className="truncate">{stream.title}</span>
                  </div>
                  <Hint label="Open on Twitch">
                    <a href={`https://www.twitch.tv/${stream.twitchLogin}`} target="_blank" rel="noopener noreferrer" aria-label={`Open ${stream.title} on Twitch`} className={controlClass}>
                      <ExternalLink className="size-4" />
                    </a>
                  </Hint>
                  <Hint label="Close stream">
                    <button type="button" aria-label={`Close ${stream.title}`} onClick={() => onChange(ids.filter((id) => id !== stream.id))} className={`${controlClass} hover:!bg-red-600`}>
                      <X className="size-4" />
                    </button>
                  </Hint>
                </div>
                <iframe
                  src={embedUrl(stream.twitchLogin)}
                  title={`${stream.title} Twitch stream`}
                  allow="autoplay; fullscreen"
                  allowFullScreen
                  sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
                  // The player would otherwise swallow drag events.
                  className={`w-full border-0 ${isFullscreen ? 'min-h-0 flex-1' : wide ? 'aspect-[2/1]' : 'aspect-video'} ${drag || accepting ? 'pointer-events-none' : ''}`}
                />
                {accepting && (
                  <div className={`absolute inset-0 flex items-center justify-center border-2 border-dashed text-sm font-medium transition-colors ${incomingOver === stream.id ? 'border-purple-400 bg-purple-900/80 text-white' : 'border-purple-500/40 bg-black/60 text-purple-200'}`}>
                    {full ? 'Drop to replace' : 'Drop here'}
                  </div>
                )}
              </div>
            );
          })}
          {accepting && !full && (
            <div
              style={{ order: streams.length }}
              className={`flex min-h-24 items-center justify-center gap-2 rounded-xl border-2 border-dashed text-sm text-purple-200 ${streams.length !== 3 ? 'col-span-full' : ''} ${incomingOver === 'stage' ? 'border-purple-400 bg-purple-500/20' : 'border-purple-500/40'}`}
            >
              <Plus className="size-4" /> Add to the end
            </div>
          )}
        </div>
      )}

      {drag && dragged && (
        <div
          className="pointer-events-none fixed z-[300] flex items-center gap-2 rounded-full border border-purple-400 bg-neutral-900/95 px-3 py-1.5 text-sm text-white shadow-2xl"
          style={{ left: drag.x + 12, top: drag.y + 12 }}
        >
          <GripVertical className="size-4" />
          {dragged.title}
        </div>
      )}
    </div>
  );
}
