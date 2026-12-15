export type CopyState = {
  copied: boolean;
  fallback: string;
  selectRequest: number;
};

type TimerHandle = ReturnType<typeof setTimeout>;

export type CopyControllerOptions = {
  writeClipboard: (value: string) => Promise<void>;
  onChange: (state: CopyState) => void;
  delayMs?: number;
  schedule?: (callback: () => void, ms: number) => TimerHandle;
  cancel?: (handle: TimerHandle) => void;
};

/** Pure state and timer controller for CopyableField clipboard interactions. */
export function createCopyController({
  writeClipboard,
  onChange,
  delayMs = 2000,
  schedule = (callback, ms) => setTimeout(callback, ms),
  cancel = handle => clearTimeout(handle),
}: CopyControllerOptions) {
  let state: CopyState = { copied: false, fallback: "", selectRequest: 0 };
  let timer: TimerHandle | null = null;
  let copying = false;
  let disposed = false;
  let generation = 0;

  function update(next: CopyState) {
    state = next;
    onChange(state);
  }

  function cancelTimer() {
    if (timer !== null) {
      cancel(timer);
      timer = null;
    }
  }

  return {
    getState: () => state,

    mount() {
      disposed = false;
    },

    dispose() {
      disposed = true;
      copying = false;
      generation += 1;
      cancelTimer();
    },

    resetForValueChange() {
      generation += 1;
      copying = false;
      cancelTimer();
      if (state.copied || state.fallback) {
        update({ ...state, copied: false, fallback: "" });
      }
    },

    clearCopied() {
      cancelTimer();
      if (state.copied) {
        update({ ...state, copied: false });
      }
    },

    async copy(value: string, { isDisabled = false, fallbackMessage }: {
      isDisabled?: boolean;
      fallbackMessage: string;
    }) {
      if (isDisabled || copying || disposed) return;
      const current = generation;
      copying = true;
      if (state.fallback) {
        update({ ...state, fallback: "" });
      }
      try {
        await writeClipboard(value);
        if (disposed || generation !== current) return;
        cancelTimer();
        update({ ...state, copied: true, fallback: "" });
        timer = schedule(() => {
          timer = null;
          if (disposed || generation !== current) return;
          if (state.copied) {
            update({ ...state, copied: false });
          }
        }, delayMs);
      } catch {
        if (disposed || generation !== current) return;
        cancelTimer();
        update({
          copied: false,
          fallback: fallbackMessage,
          selectRequest: state.selectRequest + 1,
        });
      } finally {
        if (generation === current) {
          copying = false;
        }
      }
    },
  };
}
