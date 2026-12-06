from io import BytesIO

from PIL import Image, ImageOps, UnidentifiedImageError
from fastapi import HTTPException
from starlette.datastructures import UploadFile

MAX_PHOTO_BYTES = 5 * 1024 * 1024
MAX_PHOTOS = 5
MAX_PAYLOAD_BYTES = 128 * 1024
MAX_REQUEST_BYTES = MAX_PHOTOS * MAX_PHOTO_BYTES + MAX_PAYLOAD_BYTES * 2


def decode_photo(upload: UploadFile) -> bytes:
    data = upload.file.read(MAX_PHOTO_BYTES + 1)
    if len(data) > MAX_PHOTO_BYTES:
        raise HTTPException(413, "Each photograph must be at most 5 MB.")
    try:
        with Image.open(BytesIO(data), formats=["JPEG", "PNG", "WEBP"]) as image:
            if image.width * image.height > 20_000_000:
                raise HTTPException(413, "Each photograph must be at most 20 megapixels.")
            corrected = ImageOps.exif_transpose(image)
            corrected.thumbnail((1920, 1920))
            output = BytesIO()
            # Create clean pixels so EXIF and other source metadata stay private.
            clean = Image.new("RGB", corrected.size)
            clean.paste(corrected.convert("RGB"))
            clean.save(output, "WEBP", quality=82)
            return output.getvalue()
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError, ValueError) as exc:
        raise HTTPException(422, "Choose a valid JPG, PNG or WebP photograph.") from exc
