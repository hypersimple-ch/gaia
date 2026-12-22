"use client";

import { useCallback, useLayoutEffect, useRef, useState, type RefCallback, type TouchEvent, type WheelEvent } from 'react';

/** Farther than this from its end, in pixels, a conversation shows « Revenir en bas » (DESIGN.md). */
const farFromEnd = 160;

const fromEnd = (log: HTMLElement) => log.scrollHeight - log.clientHeight - log.scrollTop;

/**
 * The scroll of the conversation shown (#368). While Gaia writes, the page follows the answer as long as one
 * stays at its end: a scroll up, however small, stops it, and coming back to the end starts it again. A
 * conversation that opens follows; one that is over opens where the browser leaves it, at its top.
 *
 * `log` goes on the element that scrolls. `far` tells that its end is more than 160 px away. `toEnd()` leads to
 * its very end, bottom margin included, at once, and follows the answer again.
 */
export function useConversationScroll(conversation: string | undefined, running: boolean) {
  const element = useRef<HTMLElement>(null);
  const following = useRef(true);
  // Where the conversation was last seen scrolled to: lower than that, one has scrolled up.
  const lastTop = useRef(0);
  // A finger holds the conversation: nothing moves under it.
  const held = useRef(false);
  const shown = useRef(conversation);
  const wasRunning = useRef(false);
  const [far, setFar] = useState(false);

  const attach: RefCallback<HTMLElement> = useCallback(log => {
    element.current = log;
    if (!log) return;
    lastTop.current = log.scrollTop;
    // The room the conversation has changes with the window and with the message that grows.
    const observer = new ResizeObserver(() => setFar(fromEnd(log) > farFromEnd));
    observer.observe(log);
    return () => { observer.disconnect(); element.current = null; setFar(false); };
  }, []);

  // After each render: what was added is followed, and the distance to the end is measured again.
  useLayoutEffect(() => {
    const log = element.current;
    if (shown.current !== conversation) {
      shown.current = conversation;
      following.current = true;
      wasRunning.current = false;
      lastTop.current = log?.scrollTop ?? 0;
    }
    // The answer that ends is followed to its last line.
    const written = running || wasRunning.current;
    wasRunning.current = running;
    if (!log) return;
    if (written) {
      // A scroll up the page has not been told of yet.
      if (log.scrollTop < lastTop.current && fromEnd(log) > 1) following.current = false;
      if (following.current && !held.current) log.scrollTop = log.scrollHeight;
    }
    lastTop.current = log.scrollTop;
    setFar(fromEnd(log) > farFromEnd);
  });

  const toEnd = useCallback(() => {
    following.current = true;
    const log = element.current;
    if (!log) return;
    log.scrollTop = log.scrollHeight;
    lastTop.current = log.scrollTop;
    setFar(false);
  }, []);

  const hold = (event: TouchEvent) => { held.current = event.touches.length > 0; };
  return {
    far,
    toEnd,
    log: {
      ref: attach,
      onScroll() {
        const log = element.current;
        if (!log) return;
        const distance = fromEnd(log);
        if (distance <= 1) following.current = true;
        else if (log.scrollTop < lastTop.current) following.current = false;
        lastTop.current = log.scrollTop;
        setFar(distance > farFromEnd);
      },
      // The wheel turned up tells it before the page has scrolled: an answer written meanwhile would lead back.
      onWheel(event: WheelEvent) { if (event.deltaY < 0 && element.current?.scrollTop) following.current = false; },
      onTouchStart: hold, onTouchEnd: hold, onTouchCancel: hold,
    },
  };
}
