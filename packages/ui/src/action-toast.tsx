"use client";

import {
  Button, Text,
  UNSTABLE_Toast as Toast,
  UNSTABLE_ToastContent as ToastContent,
  UNSTABLE_ToastQueue as ToastQueue,
  UNSTABLE_ToastRegion as ToastRegion,
} from "react-aria-components";
import { useEffect, useState } from "react";
import { Pictogram } from "./notice";

type ActionResult = { title?: string; description?: string; error?: boolean; href?: string; linkLabel?: string };

export function ActionToast({ title, description, error, href, linkLabel, onDismiss }: ActionResult & { onDismiss?: () => void }) {
  const [queue] = useState(() => new ToastQueue<ActionResult>({ maxVisibleToasts: 1 }));

  useEffect(() => {
    if (!title) return;
    const key = queue.add({ title, description, error, href, linkLabel }, { timeout: error ? 0 : href ? 15_000 : 5_000 });
    return () => queue.close(key);
  }, [queue, title, description, error, href, linkLabel]);

  return (
    <ToastRegion queue={queue} className="gaia-action-toast-region" aria-label="Notifications">
      {({ toast }) => (
        <Toast toast={toast} className="gaia-action-toast" data-error={toast.content.error || undefined}>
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
