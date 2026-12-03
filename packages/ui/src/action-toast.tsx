"use client";

import { Toast, ToastQueue } from "@heroui/react";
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
    <Toast.Provider queue={queue} placement="top" width="24rem" className="gaia-action-toast-region" aria-label="Notifications">
      {({ toast }) => (
        <Toast toast={toast} className="gaia-action-toast" data-error={toast.content.error || undefined}>
          <Toast.Indicator>
            <Pictogram name={toast.content.error ? "alerte" : "coche"} />
          </Toast.Indicator>
          <Toast.Content>
            <Toast.Title>{toast.content.title}</Toast.Title>
            {toast.content.description && <Toast.Description>{toast.content.description}</Toast.Description>}
            {toast.content.href && <a href={toast.content.href}>{toast.content.linkLabel}</a>}
          </Toast.Content>
          <Toast.CloseButton aria-label="Fermer la notification" onPress={onDismiss} />
        </Toast>
      )}
    </Toast.Provider>
  );
}
