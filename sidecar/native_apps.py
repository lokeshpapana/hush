"""Explicit, optional Windows desktop launch tool. No shell, arguments, paths, browser data or elevation."""
from collections import deque
from pathlib import Path
from typing import Callable
import os
import subprocess
import time

APPS = {"calculator": "calc.exe", "notepad": "notepad.exe"}
MAX_LAUNCHES = 2
RATE_SECONDS = 60

class NativeAppError(ValueError):
    pass

def validate_app_request(payload: object) -> str:
    """Exact request and consent. Pairing is separately validated by the websocket protocol."""
    if not isinstance(payload, dict) or set(payload) != {"type", "version", "app", "pairingCode", "consent"}:
        raise NativeAppError("Invalid native-app request.")
    if payload.get("type") != "open_app" or type(payload.get("version")) is not int or payload["version"] != 1:
        raise NativeAppError("Invalid native-app request.")
    app = payload.get("app")
    if not isinstance(app, str) or app not in APPS:
        raise NativeAppError("App is not on the fixed native launcher allowlist.")
    approval = payload.get("consent")
    if (not isinstance(approval, dict) or set(approval) != {"confirmed", "app", "localOnly"}
            or approval.get("confirmed") is not True or approval.get("localOnly") is not True
            or approval.get("app") != app):
        raise NativeAppError("Review and approve the exact local app first.")
    return app

def windows_system_directory() -> Path:
    """Ask Windows directly; never trust request-supplied paths or environment variables."""
    if os.name != "nt":
        raise NativeAppError("Native app launcher is Windows-only.")
    import ctypes
    buf = ctypes.create_unicode_buffer(32768)
    n = ctypes.windll.kernel32.GetSystemDirectoryW(buf, len(buf))
    if not n or n >= len(buf):
        raise NativeAppError("Windows system directory could not be verified.")
    return Path(buf.value).resolve(strict=True)

class NativeLauncher:
    def __init__(self, *, system_directory: Callable[[], Path]=windows_system_directory,
                 start: Callable[..., object]=subprocess.Popen, clock: Callable[[], float]=time.monotonic):
        self._system_directory = system_directory
        self._start = start
        self._clock = clock
        self._recent: deque[float] = deque()

    @staticmethod
    def descriptor() -> dict:
        return {"apps": list(APPS), "localOnly": True, "requiresConsent": True, "requiresPairing": True, "maxLaunchesPerMinute": MAX_LAUNCHES}

    def open(self, app: str) -> dict:
        if app not in APPS:
            raise NativeAppError("App is not on the fixed native launcher allowlist.")
        now = self._clock()
        while self._recent and now - self._recent[0] >= RATE_SECONDS:
            self._recent.popleft()
        if len(self._recent) >= MAX_LAUNCHES:
            raise NativeAppError("Local app launch limit reached. Wait before retrying.")
        try:
            directory = self._system_directory().resolve(strict=True)
            # Reject symlinks/reparse overrides outside the trusted fixed system directory.
            path = (directory / APPS[app]).resolve(strict=True)
            if path.parent != directory or path.name.casefold() != APPS[app] or not path.is_file():
                raise NativeAppError("Approved Windows application could not be verified.")
            self._recent.append(now)
            process = self._start([str(path)], shell=False, cwd=str(directory),
                                  stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                  stderr=subprocess.DEVNULL, close_fds=True)
        except NativeAppError:
            raise
        except (OSError, RuntimeError):
            raise NativeAppError("Windows did not confirm the app launch request.") from None
        pid = getattr(process, "pid", None)
        if type(pid) is not int or pid <= 0:
            raise NativeAppError("Windows returned no valid process receipt.")
        # AppX/packaged apps may hand off to a different process. Do not assert a window is visible.
        return {"ok": True, "app": app, "status": "launch_requested", "pid": pid,
                "message": "Windows accepted the launch request; verify the visible app window."}
