"""Chooses the GPU that reads a PDF, so that nobody waits for one that starts slowly."""

import queue
import threading

# With a snapshot of its memory, a GPU is ready within this time, also when none was running
SLOW_START_SECONDS = 10


class FirstReadyReader:
    """Stands in for the `ask` function of one of the readers (classes with a GPU, in order of
    preference). A start without a snapshot takes over 2 minutes, and we can't see beforehand which
    one that is. So when the first reader isn't ready in time, the next one starts too, and the one
    that is ready first gets all pages."""

    def __init__(self, readers: list):
        self._readers = readers
        self._reader = None
        self._chosen = threading.Event()
        threading.Thread(target=self._choose, daemon=True).start()

    def spawn(self, *args):
        self._chosen.wait()
        return self._reader.ask.spawn(*args)

    def _choose(self) -> None:
        ready = queue.Queue()

        def start(reader) -> None:
            try:
                reader.prepare.remote()
            except Exception as e:  # noqa: BLE001 (another one may work)
                print(f"[gpus] A GPU did not start: {e}")
                ready.put(None)
            else:
                ready.put(reader)

        waiting = list(self._readers)
        starting = 0
        while self._reader is None and (waiting or starting):
            if waiting:
                # A slow one is not cancelled later: when it is done, Modal has its snapshot
                threading.Thread(target=start, args=(waiting.pop(0),), daemon=True).start()
                starting += 1
            try:
                self._reader = ready.get(timeout=SLOW_START_SECONDS if waiting else None)
                starting -= 1
            except queue.Empty:
                print("[gpus] The GPU starts slowly, so another one starts too")
        # If all failed, the pages get the error of the first one
        self._reader = self._reader or self._readers[0]
        self._chosen.set()
