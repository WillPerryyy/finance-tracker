from fastapi import APIRouter

from ..config import settings
from ..services import update_service
from ..storage import read_json
from ..version import VERSION

router = APIRouter(prefix="/api/updates", tags=["updates"])


@router.get("")
async def check_updates(force: bool = False) -> dict:
    """Automatic checks respect the setting. `force` is the "Check now" button."""
    enabled = (read_json(settings.settings_path) or {}).get("check_updates", True) is not False
    if not enabled and not force:
        return {"current": VERSION, "latest": None, "available": False, "url": update_service.RELEASES_URL, "error": False}
    return await update_service.check(force)
