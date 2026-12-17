"use client";

import {
  Button, Text,
  UNSTABLE_Toast as Toast,
  UNSTABLE_ToastContent as ToastContent,
  UNSTABLE_ToastQueue as ToastQueue,
  UNSTABLE_ToastRegion as ToastRegion,
} from "react-aria-components";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Pictogram } from "./notice";
import { useScreenTheme } from "./screen-theme";

type ActionResult = { title?: string; description?: string; error?: boolean; href?: string; linkLabel?: string };

export function ActionToast({ title, description, error, href, linkLabel, onDismiss }: ActionResult & { onDismiss?: () => void }) {
  const visible = useRef<HTMLDivElement>(null);
  // The region opens in a portal, outside the screen: it takes the theme of the espace with it.
  const theme = useScreenTheme();
  const [queue] = useState(() => new ToastQueue<ActionResult>({
    maxVisibleToasts: 1,
    wrapUpdate(notify, action) {
      const toast = visible.current;
      if (action !== "remove" || !toast) {
        notify();
        return;
      }
      // The stylesheet plays its exit (styles.css, .gaia-action-toast[data-exiting]); the toast is taken away once
      // it is over. Notify even if a newer result replaces this element during its exit.
      toast.setAttribute("data-exiting", "");
      void Promise.all(toast.getAnimations().map(animation => animation.finished)).then(notify, notify);
    },
  }));
  // RAC registers the F6 landmark on mount. Mount the region only once its
  // portal has a visible toast, so the landmark ref points at the actual DOM.
  const subscribe = useCallback((notify: () => void) => queue.subscribe(notify), [queue]);
  const hasToasts = useSyncExternalStore(subscribe, () => queue.visibleToasts.length > 0, () => false);

  useEffect(() => {
    if (!title) return;
    const key = queue.add({ title, description, error, href, linkLabel }, { timeout: error ? 0 : href ? 15_000 : 5_000 });
    return () => queue.close(key);
  }, [queue, title, description, error, href, linkLabel]);

  if (!hasToasts) return null;
  return (
    <ToastRegion queue={queue} className="gaia-action-toast-region" style={theme} aria-label="Notifications">
      {({ toast }) => (
        <Toast ref={visible} toast={toast} className="gaia-action-toast" data-error={toast.content.error || undefined}>
          <Pictogram className="gaia-action-toast-indicator" name={toast.content.error ? "alerte" : "coche"} />
          <div className="gaia-action-toast-message">
            <ToastContent>
              <Text slot="title" className="gaia-action-toast-title">{toast.content.title}</Text>
              {toast.content.description && <Text slot="description" className="gaia-action-toast-description">{toast.content.description}</Text>}
            </ToastContent>
            {toast.content.href && <a href={toast.content.href}>{toast.content.linkLabel}</a>}
          </div>
          <Button slot="close" className="gaia-action-toast-close" aria-label="Fermer la notification" onPress={onDismiss}>
            <Pictogram name="croix" />
          </Button>
        </Toast>
      )}
    </ToastRegion>
  );
}
