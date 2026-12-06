"""Audit-only pytest plugin: no external network or access to an existing local app.

Blocked calls are failures (not fake provider successes or automatically skipped tests).
Only ephemeral loopback ports used by isolated test servers are allowed.
"""

import ipaddress
import socket

_connect = socket.socket.connect
_connect_ex = socket.socket.connect_ex
_getaddrinfo = socket.getaddrinfo


class AuditNetworkBlocked(RuntimeError):
    pass


def _allowed(host, port):
    try:
        local = host in {"localhost", b"localhost"} or ipaddress.ip_address(host).is_loopback
        return local and int(port) >= 10000
    except (TypeError, ValueError):
        return False


def _guarded_connect(self, address):
    if self.family in {socket.AF_INET, socket.AF_INET6} and not _allowed(address[0], address[1]):
        raise AuditNetworkBlocked("AUDIT_NETWORK_BLOCKED: external or existing-service connection")
    return _connect(self, address)


def _guarded_connect_ex(self, address):
    if self.family in {socket.AF_INET, socket.AF_INET6} and not _allowed(address[0], address[1]):
        raise AuditNetworkBlocked("AUDIT_NETWORK_BLOCKED: external or existing-service connection")
    return _connect_ex(self, address)


def _guarded_getaddrinfo(host, port, *args, **kwargs):
    if host is not None and not _allowed(host, port):
        raise AuditNetworkBlocked("AUDIT_NETWORK_BLOCKED: external DNS/service lookup")
    return _getaddrinfo(host, port, *args, **kwargs)


def pytest_configure(config):
    socket.socket.connect = _guarded_connect
    socket.socket.connect_ex = _guarded_connect_ex
    socket.getaddrinfo = _guarded_getaddrinfo


def pytest_unconfigure(config):
    socket.socket.connect = _connect
    socket.socket.connect_ex = _connect_ex
    socket.getaddrinfo = _getaddrinfo
