import io
import unittest
import subprocess
import tempfile
from pathlib import Path
from unittest.mock import Mock, patch
from PIL import Image
from provider import digest, normalize_media, screen_media, RekognitionModeration

class ProviderTest(unittest.TestCase):
    def image(self):
        buffer = io.BytesIO()
        Image.new("RGB", (300, 300), "green").save(buffer, format="PNG")
        return buffer.getvalue()
    def test_real_decode_and_checksum(self):
        raw = self.image()
        normalized, duration = normalize_media(raw, "image/png", digest(raw))
        self.assertIsNone(duration)
        with Image.open(io.BytesIO(normalized)) as image:
            self.assertEqual(image.size, (300, 300))
        with self.assertRaises(ValueError):
            normalize_media(raw, "image/png", "0"*64)
        with self.assertRaises(Exception):
            normalize_media(b"not png", "image/png", digest(b"not png"))
    def test_missing_scanner_or_visual_provider_never_pass(self):
        raw = self.image()
        self.assertEqual(screen_media(raw, "image/png", digest(raw), None, lambda _: "PASS")["content"], "UNAVAILABLE")
        m = Mock()
        self.assertEqual(screen_media(raw, "image/png", digest(raw), m, lambda _: "BLOCKED")["malware"], "BLOCKED")
        m.screen.assert_not_called()
    def test_aws_image_and_video_contract_with_mock_credentials(self):
        rek, s3 = Mock(), Mock()
        m = RekognitionModeration(rek, s3, "disposable-private", 90, "synthetic-policy", 1)
        rek.detect_moderation_labels.return_value = {"ModerationModelVersion":"test", "ModerationLabels":[]}
        self.assertEqual(m.screen(self.image(), "image/png"), "PASS")
        rek.detect_moderation_labels.return_value = {"ModerationModelVersion":"test", "ModerationLabels":[{"Name":"test"}]}
        self.assertEqual(m.screen(self.image(), "image/png"), "REVIEW_REQUIRED")
        s3.get_public_access_block.return_value = {"PublicAccessBlockConfiguration": {k:True for k in ("BlockPublicAcls","IgnorePublicAcls","BlockPublicPolicy","RestrictPublicBuckets")}}
        rek.start_content_moderation.return_value = {"JobId":"synthetic"}
        rek.get_content_moderation.return_value = {"JobStatus":"SUCCEEDED","ModerationModelVersion":"test","ModerationLabels":[]}
        self.assertEqual(m.screen(b"synthetic-video", "video/mp4"), "PASS")
        rek.get_content_moderation.return_value = {"JobStatus":"SUCCEEDED","ModerationModelVersion":"test","ModerationLabels":[],"NextToken":"more"}
        self.assertEqual(m.screen(b"synthetic-video", "video/mp4"), "REVIEW_REQUIRED")
        rek.get_content_moderation.return_value = {"JobStatus":"FAILED"}
        self.assertEqual(m.screen(b"synthetic-video", "video/mp4"), "UNAVAILABLE")
        self.assertNotIn("ACL", s3.put_object.call_args.kwargs)
        self.assertEqual(s3.put_object.call_args.kwargs["ServerSideEncryption"], "AES256")

    def test_pending_video_never_passes_and_reuses_provider_token(self):
        rek, s3 = Mock(), Mock()
        m = RekognitionModeration(rek, s3, "disposable-private", 90, "synthetic-policy", 120)
        s3.get_public_access_block.return_value = {"PublicAccessBlockConfiguration": {k: True for k in ("BlockPublicAcls", "IgnorePublicAcls", "BlockPublicPolicy", "RestrictPublicBuckets")}}
        rek.start_content_moderation.return_value = {"JobId": "synthetic"}
        rek.get_content_moderation.return_value = {"JobStatus": "IN_PROGRESS"}
        raw = b"synthetic-video"
        with patch("provider.time.monotonic", side_effect=[0, 0, 5, 5]), patch("provider.time.sleep"):
            first = screen_media(raw, "video/mp4", digest(raw), m, lambda _: "PASS")
        self.assertEqual(first["content"], "PENDING")
        token = rek.start_content_moderation.call_args.kwargs["ClientRequestToken"]
        rek.get_content_moderation.return_value = {"JobStatus": "SUCCEEDED", "ModerationModelVersion": "test", "ModerationLabels": []}
        second = screen_media(raw, "video/mp4", digest(raw), m, lambda _: "PASS")
        self.assertEqual(second["content"], "PASS")
        self.assertEqual(rek.start_content_moderation.call_args.kwargs["ClientRequestToken"], token)

    def test_real_video_decode_and_duration_rejection(self):
        with tempfile.TemporaryDirectory() as directory:
            file = Path(directory) / "test.mp4"
            def generate(seconds):
                subprocess.run(["ffmpeg","-nostdin","-v","error","-y","-f","lavfi","-i","color=c=blue:s=320x240:r=10",
                                "-t",str(seconds),"-c:v","libx264","-pix_fmt","yuv420p","-metadata","title=private-fixture",str(file)],check=True)
                return file.read_bytes()
            raw = generate(10)
            output, duration = normalize_media(raw, "video/mp4", digest(raw))
            self.assertEqual(duration, 10000)
            self.assertNotIn(b"private-fixture", output)
            long = generate(10.2)
            with self.assertRaises(ValueError):
                normalize_media(long, "video/mp4", digest(long))
    def test_private_video_provider_bucket_is_required(self):
        rek,s3=Mock(),Mock()
        s3.get_public_access_block.return_value={}
        m=RekognitionModeration(rek,s3,"synthetic",90,"test",1)
        self.assertEqual(m.screen(b"synthetic-video","video/mp4"),"UNAVAILABLE")
        s3.put_object.assert_not_called()

if __name__ == "__main__":
    unittest.main()
