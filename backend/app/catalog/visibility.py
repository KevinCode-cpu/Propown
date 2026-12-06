from sqlalchemy import or_, select

from ..models import properties, users

land = properties.c
owner_active = select(users.c.id).where(users.c.id == land.owner_id, users.c.active.is_(True)).exists()
publicly_available = (
    (land.status == "Available") & land.admin_hidden.is_(False) & or_(land.owner_id.is_(None), owner_active)
)
