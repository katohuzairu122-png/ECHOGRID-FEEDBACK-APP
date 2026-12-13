import io
import unittest
from unittest.mock import Mock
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
        rek.start_content_moderation.return_value = {"JobId":"synthetic"}
        rek.get_content_moderation.return_value = {"JobStatus":"SUCCEEDED","ModerationModelVersion":"test","ModerationLabels":[]}
        self.assertEqual(m.screen(b"synthetic-video", "video/mp4"), "PASS")
        rek.get_content_moderation.return_value = {"JobStatus":"SUCCEEDED","ModerationModelVersion":"test","ModerationLabels":[],"NextToken":"more"}
        self.assertEqual(m.screen(b"synthetic-video", "video/mp4"), "REVIEW_REQUIRED")
        rek.get_content_moderation.return_value = {"JobStatus":"FAILED"}
        self.assertEqual(m.screen(b"synthetic-video", "video/mp4"), "UNAVAILABLE")
        self.assertNotIn("ACL", s3.put_object.call_args.kwargs)
        self.assertEqual(s3.put_object.call_args.kwargs["ServerSideEncryption"], "AES256")

if __name__ == "__main__":
    unittest.main()
