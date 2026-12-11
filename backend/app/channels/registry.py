"""Channel registry: builds the channels named in ENABLED_CHANNELS."""

import logging
from collections.abc import Callable

from fastapi import Request
from pydantic import BaseModel

from app.channels.base import Channel, DeliveryResult, DeliveryState, OutboundMessage
from app.channels.in_app import InAppChannel
from app.channels.webpush import WebPushChannel
from app.core.config import Settings

logger = logging.getLogger("carevoice.channels")

# A factory returns None when the channel's keys are not set: it is then off, never a crash.
AVAILABLE: dict[str, Callable[[Settings], Channel | None]] = {
    "in_app": lambda _settings: InAppChannel(),
    "webpush": WebPushChannel.from_settings,
}
PLANNED = {"whatsapp", "sms", "ivr"}


class ChannelStatus(BaseModel):
    name: str
    status: str  # "enabled" | "key_not_set" | "not_built" | "unknown"


class ChannelRegistry:
    def __init__(self, settings: Settings) -> None:
        self.channels: dict[str, Channel] = {}
        self._status: list[ChannelStatus] = []
        for name in settings.channel_names:
            factory = AVAILABLE.get(name)
            channel = factory(settings) if factory is not None else None
            if channel is not None:
                self.channels[name] = channel
                self._status.append(ChannelStatus(name=name, status="enabled"))
            elif factory is not None:
                logger.warning("channel %r has no keys set, skipping", name)
                self._status.append(ChannelStatus(name=name, status="key_not_set"))
            else:
                state = "not_built" if name in PLANNED else "unknown"
                logger.warning("channel %r is %s, skipping", name, state)
                self._status.append(ChannelStatus(name=name, status=state))
        if not self.channels:  # the patient must always be reachable in the app
            self.channels["in_app"] = InAppChannel()
            self._status.append(ChannelStatus(name="in_app", status="enabled"))

    def get(self, name: str) -> Channel | None:
        return self.channels.get(name)

    async def send_all(self, message: OutboundMessage) -> list[DeliveryResult]:
        """Send through every enabled channel; one failing channel never stops the others."""
        results: list[DeliveryResult] = []
        for name, channel in self.channels.items():
            try:
                results.append(await channel.send(message))
            except Exception as exc:  # noqa: BLE001 - report and continue
                logger.exception("channel %s failed", name)
                results.append(DeliveryResult(name, DeliveryState.failed, str(exc)))
        return results

    def statuses(self) -> list[ChannelStatus]:
        return list(self._status)


def get_channels(request: Request) -> ChannelRegistry:
    """FastAPI dependency."""
    registry: ChannelRegistry = request.app.state.channels
    return registry
