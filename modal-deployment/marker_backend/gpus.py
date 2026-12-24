"""Chooses the GPU that reads a page, so that nobody waits for one that starts slowly."""

import threading

# With a snapshot of its memory, a GPU is ready within this time, also when none was running
SLOW_START_SECONDS = 10


class FirstReadyReader:
    """Stands in for the `ask` function of one of the readers (classes with a GPU, in order of
    preference). A start without a snapshot takes over 2 minutes, and we can't see beforehand which
    one that is. So when a reader isn't ready in time, the next one starts too. Each page goes to
    the best one that is ready at that moment."""

    def __init__(self, readers: list):
        self._readers = readers
        self._ready = set()  # Their places in the list
        self._failed = set()
        self._can_read = threading.Event()
        threading.Thread(target=self._start_all, daemon=True).start()

    def spawn(self, *args):
        self._can_read.wait()
        # If all failed, the page gets the error of the first one
        return self._readers[min(self._ready, default=0)].ask.spawn(*args)

    def _start_all(self) -> None:
        for number in range(len(self._readers)):
            if number:
                print("[gpus] The GPU starts slowly or not at all, so another one starts too")
            done = threading.Event()
            # A slow one is not cancelled: it reads the rest of a long PDF, and Modal has its
            # snapshot the next time
            threading.Thread(target=self._start, args=(number, done), daemon=True).start()
            done.wait(SLOW_START_SECONDS)
            if self._ready:
                return

    def _start(self, number: int, done: threading.Event) -> None:
        try:
            self._readers[number].prepare.remote()
        except Exception as e:  # noqa: BLE001 (another one may work)
            print(f"[gpus] A GPU did not start: {e}")
            self._failed.add(number)
        else:
            self._ready.add(number)
        if self._ready or len(self._failed) == len(self._readers):
            self._can_read.set()
        done.set()
