"""Private official media processor. No default external moderation or publication permission.

Run only in an isolated non-root container with bounded CPU, memory and temporary storage,
a private network listener and approved egress. The Worker gateway authenticates to it.
AWS is an OPTIONAL adapter; no account, bucket, credential or paid service is created here.
"""
import hashlib
import hmac
import io
import json
import os
import subprocess
import tempfile
import time
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

from PIL import Image, ImageOps
from normalize_video import normalize

TYPES = {"image/png": ("PNG", 3 * 1024**2), "image/jpeg": ("JPEG", 3 * 1024**2),
         "image/webp": ("WEBP", 3 * 1024**2), "video/mp4": ("MP4", 5 * 1024**2)}
Image.MAX_IMAGE_PIXELS = 3200 * 3200

def digest(data):
    return hashlib.sha256(data).hexdigest()

def checked(data, mime, checksum):
    if mime not in TYPES or not 0 < len(data) <= TYPES[mime][1] or not hmac.compare_digest(digest(data), checksum):
        raise ValueError("invalid media input")

def normalize_media(data, mime, checksum):
    checked(data, mime, checksum)
    duration = None
    if mime == "video/mp4":
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "source.mp4"
            target = Path(directory) / "normalized.mp4"
            source.write_bytes(data)
            evidence = normalize(source, target)
            output = target.read_bytes()
            duration = evidence["durationMs"]
    else:
        fmt = TYPES[mime][0]
        with Image.open(io.BytesIO(data), formats=[fmt]) as img:
            if img.format != fmt or getattr(img, "n_frames", 1) != 1:
                raise ValueError("unsupported image")
            if not (200 <= min(img.size) <= max(img.size) <= 3200):
                raise ValueError("invalid dimensions")
            img.load()
            oriented = ImageOps.exif_transpose(img)
            mode = "RGBA" if fmt != "JPEG" and "A" in oriented.getbands() else "RGB"
            # New pixel-only image; do not carry EXIF, ICC, comments or original info.
            pixels = oriented.convert(mode)
            clean = Image.frombytes(mode, pixels.size, pixels.tobytes())
            stream = io.BytesIO()
            clean.save(stream, format=fmt)
            output = stream.getvalue()
    checked(output, mime, digest(output))
    return output, duration

def malware_scan(data):
    # Missing scanner or stale/missing signatures is unavailable, never clean.
    with tempfile.TemporaryDirectory() as directory:
        file = Path(directory) / "media"
        file.write_bytes(data)
        try:
            result = subprocess.run(["clamscan", "--no-summary", "--stdout", str(file)],
                                    stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                    stderr=subprocess.DEVNULL, timeout=12, check=False)
        except (OSError, subprocess.TimeoutExpired):
            return "UNAVAILABLE"
    return {0: "PASS", 1: "BLOCKED"}.get(result.returncode, "UNAVAILABLE")

class RekognitionModeration:
    """Optional, private S3 + Rekognition provider. No label threshold is invented.
    Owner-approved confidence and policy version must be explicitly supplied.
    All detected labels are conservatively referred to human review, not auto-rejected.
    """
    def __init__(self, rekognition, s3, bucket, threshold, policy_version, deadline_seconds):
        if not bucket or not 0 < threshold <= 100 or not policy_version or not 0 < deadline_seconds <= 120:
            raise ValueError("moderation policy not configured")
        self.rekognition, self.s3, self.bucket = rekognition, s3, bucket
        self.threshold, self.policy_version, self.deadline = threshold, policy_version, deadline_seconds

    def screen(self, data, mime):
        if mime != "video/mp4":
            # Rekognition accepts JPEG/PNG. Decode normalized WebP to PNG losslessly for analysis.
            if mime == "image/webp":
                with Image.open(io.BytesIO(data)) as image:
                    stream = io.BytesIO()
                    image.save(stream, format="PNG")
                    data = stream.getvalue()
            if len(data) > 5 * 1024**2:
                return "REVIEW_REQUIRED"
            result = self.rekognition.detect_moderation_labels(Image={"Bytes": data}, MinConfidence=self.threshold)
            if not result.get("ModerationModelVersion") or not isinstance(result.get("ModerationLabels"), list):
                return "UNAVAILABLE"
            return "REVIEW_REQUIRED" if result["ModerationLabels"] else "PASS"

        # Immutable, checksum-addressed private provider copy. No public ACL.
        # The provider bucket must already have an approved temporary-copy lifecycle;
        # this implementation does not delete evidence or invent a retention duration.
        checksum = digest(data)
        key = "tentaship-official-moderation/" + checksum + ".mp4"
        public = self.s3.get_public_access_block(Bucket=self.bucket).get("PublicAccessBlockConfiguration", {})
        if not all(public.get(k) is True for k in ("BlockPublicAcls", "IgnorePublicAcls", "BlockPublicPolicy", "RestrictPublicBuckets")):
            return "UNAVAILABLE"
        self.s3.put_object(Bucket=self.bucket, Key=key, Body=data, ContentType=mime,
                           Metadata={"sha256": checksum}, ServerSideEncryption="AES256")
        token = hashlib.sha256((checksum + ":" + self.policy_version + ":" + str(self.threshold)).encode()).hexdigest()
        started = self.rekognition.start_content_moderation(
            Video={"S3Object": {"Bucket": self.bucket, "Name": key}},
            MinConfidence=self.threshold, ClientRequestToken=token)
        job = started.get("JobId")
        if not job:
            return "UNAVAILABLE"
        # A queue delivery polls only briefly. The same hash/policy idempotency token
        # resumes the provider job on a later authorized delivery; no webhook trust.
        until = time.monotonic() + min(self.deadline, 5.0)
        pending = False
        while time.monotonic() < until:
            result = self.rekognition.get_content_moderation(JobId=job, MaxResults=100)
            status = result.get("JobStatus")
            if status == "FAILED":
                return "UNAVAILABLE"
            if status == "SUCCEEDED":
                if not result.get("ModerationModelVersion") or not isinstance(result.get("ModerationLabels"), list):
                    return "UNAVAILABLE"
                # Never approve an incomplete or paginated result. Any findings require review.
                if result["ModerationLabels"] or result.get("NextToken"):
                    return "REVIEW_REQUIRED"
                return "PASS"
            if status != "IN_PROGRESS":
                return "UNAVAILABLE"
            pending = True
            time.sleep(min(1, max(0, until-time.monotonic())))
        return "PENDING" if pending else "UNAVAILABLE"

def configured_moderator():
    if os.environ.get("OFFICIAL_MEDIA_AWS_AUTHORIZED") != "true":
        return None
    import boto3
    from botocore.config import Config
    region = os.environ["AWS_REGION"]
    config = Config(connect_timeout=3, read_timeout=5, retries={"total_max_attempts": 1})
    return RekognitionModeration(
        boto3.client("rekognition", region_name=region, config=config),
        boto3.client("s3", region_name=region, config=config),
        os.environ["OFFICIAL_MEDIA_AWS_PRIVATE_BUCKET"],
        float(os.environ["OFFICIAL_MEDIA_MODERATION_CONFIDENCE"]),
        os.environ["OFFICIAL_MEDIA_MODERATION_POLICY_VERSION"],
        float(os.environ["OFFICIAL_MEDIA_MODERATION_DEADLINE_SECONDS"]))

def screen_media(data, mime, checksum, moderator, scanner=malware_scan):
    checked(data, mime, checksum)
    malware = scanner(data)
    content = "UNAVAILABLE"
    version = "unavailable"
    if malware == "PASS" and moderator is not None:
        try:
            content = moderator.screen(data, mime)
            version = moderator.policy_version
        except Exception:
            content = "UNAVAILABLE"
    return {"checksum": checksum, "policyVersion": version,
            "malware": malware if malware in ("PASS", "BLOCKED") else "UNAVAILABLE",
            "content": content if content in ("PASS", "BLOCKED", "REVIEW_REQUIRED", "PENDING") else "UNAVAILABLE"}

class PrivateServer(HTTPServer):
    def get_request(self):
        sock, address = super().get_request()
        sock.settimeout(15)
        return sock, address

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_args):
        pass
    def response(self, status, data, mime, extra=None):
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(data)))
        for name, value in (extra or {}).items():
            self.send_header(name, str(value))
        self.end_headers()
        self.wfile.write(data)
    def do_POST(self):
        secret = os.environ.get("OFFICIAL_MEDIA_SERVICE_TOKEN", "")
        supplied = self.headers.get("Authorization", "")
        if len(secret) < 32 or not hmac.compare_digest(supplied, "Bearer " + secret):
            self.response(403, b"refused", "text/plain")
            return
        if self.path not in ("/normalize", "/screen"):
            self.response(404, b"not found", "text/plain")
            return
        try:
            mime = self.headers.get("Content-Type", "")
            checksum = self.headers.get("X-Input-Sha256", "")
            length = int(self.headers.get("Content-Length", "0"))
            if mime not in TYPES or not 0 < length <= TYPES[mime][1] or self.headers.get("Transfer-Encoding"):
                raise ValueError("invalid request")
            self.connection.settimeout(15)
            data = self.rfile.read(length)
            if len(data) != length:
                raise ValueError("incomplete body")
            if self.path == "/normalize":
                checked(data, mime, checksum)
                scan = malware_scan(data)
                if scan != "PASS":
                    self.response(422 if scan == "BLOCKED" else 503, b"media refused", "text/plain")
                    return
                output, duration = normalize_media(data, mime, checksum)
                headers = {"X-Decoded": "true", "X-Metadata-Removed": "true",
                           "X-Input-Sha256": checksum, "X-Output-Sha256": digest(output)}
                if duration is not None:
                    headers["X-Duration-Ms"] = duration
                self.response(200, output, mime, headers)
            else:
                verdict = screen_media(data, mime, checksum, configured_moderator())
                self.response(200, json.dumps(verdict).encode(), "application/json")
        except (ValueError, OSError, subprocess.SubprocessError):
            self.response(422, b"media refused", "text/plain")
        except Exception:
            self.response(503, b"media unavailable", "text/plain")

if __name__ == "__main__":
    if len(os.environ.get("OFFICIAL_MEDIA_SERVICE_TOKEN", "")) < 32:
        raise SystemExit("private service authentication required")
    # Explicit deployment configuration is required to bind anything except loopback.
    PrivateServer((os.environ.get("OFFICIAL_MEDIA_LISTEN_HOST", "127.0.0.1"),
                int(os.environ.get("OFFICIAL_MEDIA_PORT", "8080"))), Handler).serve_forever()
