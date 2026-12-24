"""A minimal stand-in for the `modal` package, enough to import and drive modal_app.

Nothing here talks to Modal. `spawn.aio` returns a FakeCall that the test finishes,
fails or leaves running.
"""

import asyncio
import contextlib
import itertools
import types

# Captured before any test replaces asyncio.sleep
_real_sleep = asyncio.sleep


# Mirrors the parts of modal.exception that the app looks at
class Error(Exception):
    pass


class RemoteError(Error):
    pass


class TimeoutError_(Error):
    pass


class ConnectionError_(Error):
    pass


class ServiceError(Error):
    pass


class InternalError(Error):
    pass


class ResourceExhaustedError(Error):
    pass


class InputCancellation(BaseException):
    pass


class CancelledCallError(Exception):
    """What FakeCall.get raises after cancel. The app looks for "cancel" in the class name."""


class FunctionTimeoutError(TimeoutError_):
    pass


class OutputExpiredError(TimeoutError_):
    pass


def _exception_namespace():
    return types.SimpleNamespace(
        Error=Error,
        RemoteError=RemoteError,
        TimeoutError=TimeoutError_,
        FunctionTimeoutError=FunctionTimeoutError,
        OutputExpiredError=OutputExpiredError,
        ConnectionError=ConnectionError_,
        ServiceError=ServiceError,
        InternalError=InternalError,
        ResourceExhaustedError=ResourceExhaustedError,
        InputCancellation=InputCancellation,
    )


def _aio(fn):
    return types.SimpleNamespace(aio=fn)


class FakeCall:
    def __init__(self, object_id):
        self.object_id = object_id
        self.done = False
        self.result = None
        self.exception = None
        self.cancel_count = 0
        self.cancel_error = None
        self.get_timeouts = []
        self.get = _aio(self._get)
        self.cancel = _aio(self._cancel)

    # --- controlled by the test -------------------------------------------
    def finish(self, result):
        self.result = result
        self.done = True

    def fail(self, exception):
        self.exception = exception
        self.done = True

    # --- used by modal_app -------------------------------------------------
    async def _get(self, timeout=None):
        self.get_timeouts.append(timeout)
        if timeout == 0 and not self.done:
            raise TimeoutError()
        while not self.done:
            await _real_sleep(0.001)
        if self.exception is not None:
            raise self.exception
        return self.result

    async def _cancel(self):
        self.cancel_count += 1
        if self.cancel_error is not None:
            raise self.cancel_error
        self.fail(CancelledCallError())


class FakeSpawn:
    """`convert_pdf.spawn`: records the kwargs of each call."""

    def __init__(self, registry):
        self._registry = registry
        self._ids = itertools.count(1)
        self.kwargs = []
        self.calls = []
        self.error = None

    async def aio(self, *args, **kwargs):
        assert not args, "modal_app is expected to spawn with keyword arguments only"
        self.kwargs.append(kwargs)
        if self.error is not None:
            raise self.error
        call = FakeCall(f"fc-{next(self._ids)}")
        self.calls.append(call)
        self._registry[call.object_id] = call
        return call


class FakeDict:
    def __init__(self):
        self.data = {}

        def get(key, default=None):
            return self.data.get(key, default)

        async def get_async(key, default=None):
            return get(key, default)

        get.aio = get_async
        self.get = get

    def put(self, key, value, *, skip_if_exists=False):
        if skip_if_exists and key in self.data:
            return False
        self.data[key] = value
        return True

    @classmethod
    @contextlib.contextmanager
    def ephemeral(cls):
        yield cls()


class FakeImage:
    """Records how an image is built. Each step returns the same image."""

    def __init__(self, base, **options):
        self.base = base
        self.options = options
        self.python_sources = []
        self.requirements = None
        self.commands = []
        self.variables = {}

    def entrypoint(self, command):
        return self

    def imports(self):
        # In a test, no image has its packages
        return contextlib.suppress(ImportError)

    def pip_install_from_requirements(self, path):
        self.requirements = path
        return self

    def run_commands(self, *commands):
        self.commands.extend(commands)
        return self

    def env(self, variables):
        self.variables.update(variables)
        return self

    def add_local_python_source(self, *modules):
        self.python_sources.extend(modules)
        return self


def _passthrough(*args, **kwargs):
    return lambda fn: fn


def _method(*args, **kwargs):
    def decorate(fn):
        fn.spawn = FakeSpawn({})
        return fn

    return decorate


def _concurrent(**limits):
    def decorate(fn):
        fn.concurrency = limits
        return fn

    return decorate


def build_fake_modal():
    """Return a fresh fake `modal` module with its own Dicts and calls."""
    module = types.ModuleType("modal")
    calls = {}
    dicts = {}

    class App:
        def __init__(self, name):
            self.name = name
            module.app_name = name

        def function(self, **options):
            def decorate(fn):
                fn.modal_options = options
                fn.spawn = FakeSpawn(calls)
                return fn

            return decorate

        def cls(self, **options):
            def decorate(cls):
                cls.modal_options = options
                return cls

            return decorate

        def local_entrypoint(self, *args, **kwargs):
            return _passthrough()

    class FunctionCall:
        @staticmethod
        def from_id(call_id):
            return calls[call_id]

    module.App = App
    module.FunctionCall = FunctionCall
    module.exception = _exception_namespace()
    module.asgi_app = module.enter = _passthrough
    module.method = _method
    module.concurrent = _concurrent
    module.Image = types.SimpleNamespace(
        debian_slim=lambda **options: FakeImage("debian_slim", **options),
        from_registry=lambda tag, **options: FakeImage(tag, **options),
    )
    module.Secret = types.SimpleNamespace(from_name=lambda name, **kwargs: f"secret:{name}")
    module.Dict = types.SimpleNamespace(
        from_name=lambda name, **kwargs: dicts.setdefault(name, FakeDict()),
        ephemeral=FakeDict.ephemeral,
    )
    module.calls = calls
    module.dicts = dicts
    return module
